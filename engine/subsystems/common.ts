import { z } from "zod";
import type { DataPath } from "../load/errors";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import type { Relevance } from "../model/evidence";
import type { EntityId, EvtId, LocId, SubsystemId } from "../model/ids";
import type { ResultNote } from "../model/state";
import { BUILDS, type Build } from "../model/person";
import { GameTime } from "../model/time";
import type { EvidenceDraft, ResolverWorld } from "../runtime/resolvers";
import { COVERS, PERSON_ATTR } from "./core.vocab";
import type { EvidenceSpec, ProvenanceInput } from "./types";

/** Helpers shared by the subsystems. */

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

/**
 * Writes the people and businesses in an event's payload (`Party`) as names, and remembers which of
 * them are in the case: the record's hidden `identifies`.
 */
export function partiesIn(world: ResolverWorld): { name: (party: unknown) => string | null; people: () => string[] } {
  const found = new Set<string>();
  return {
    name: (party) => {
      if (typeof party !== "string") return null;
      const who = world.entity(party);
      if (who?.kind === "organization") {
        found.add(who.id);
        return String(who.attrs["name"] ?? "A company");
      }
      if (who?.kind !== "character") return party;
      found.add(who.id);
      return (who as Character).name;
    },
    people: () => [...found],
  };
}

/** Provenance: a record requested for a window lies inside it, and wasn't overwritten before the request. */
export function requestProblems(i: ProvenanceInput, source: Entity | Character): string[] {
  const out: string[] = [];
  const w = i.request?.window;
  const retention = i.retentionOf(source);
  for (const e of i.events) {
    if (w && (e.t < w.from || e.t > w.to)) out.push(`${e.id} is outside the requested window`);
    if (i.request && retention !== undefined && e.t < i.request.at - retention) out.push(`${e.id} was overwritten before the request`);
  }
  return out;
}

/** The case's source of a type there is only one of (a registry, the police records). */
export function sourceOfType(entities: Iterable<Entity | Character>, sourceType: string): Entity | Character | undefined {
  for (const e of entities) if (e.kind === "source" && e.attrs["sourceType"] === sourceType) return e;
  return undefined;
}

/** Load check: a case that lists a subsystem has exactly one source of its kind. */
export function checkOneSource(
  entities: readonly (Entity | Character)[],
  sourceType: string,
  what: string,
  err: (entityId: string, path: DataPath, message: string) => void,
): void {
  const found = entities.filter((e) => e.kind === "source" && e.attrs["sourceType"] === sourceType);
  for (const extra of found.slice(1)) err(extra.id, ["attrs", "sourceType"], `There is already a ${what} (${found[0]!.id}): a case has exactly one`);
  // No entity to point at: reported at the manifest's subsystems.
  if (found.length === 0) err("", ["subsystems"], `The case needs a ${what}: add a source with "sourceType": "${sourceType}" (in the case or its setting)`);
}

/** A character's description as official records give it. */
export function description(ch: Character): { age: number; heightCm: number | null; weightKg: number | null; build: Build | null; address: string | null } {
  const num = (v: unknown) => (typeof v === "number" ? v : null);
  const build = ch.attrs[PERSON_ATTR.build];
  const address = ch.attrs[PERSON_ATTR.address];
  return {
    age: ch.profile.age,
    heightCm: num(ch.attrs[PERSON_ATTR.height]),
    weightKg: num(ch.attrs[PERSON_ATTR.weight]),
    build: BUILDS.find((b) => b === build) ?? null,
    address: typeof address === "string" ? address : null,
  };
}

/** Letters and digits only, in lower case: `Dr. Ann O'Neil` → `dr ann oneil`. `*` stays: it is any run of letters. */
const nameWords = (s: string) => s.toLowerCase().replace(/['’]/g, "").split(/[^\p{L}\p{N}*]+/u).filter(Boolean);

/** What the player types to search a register by words: a name, an address. */
export const SearchWords = z
  .string()
  .trim()
  .refine((s) => nameWords(s).some((w) => w.replace(/\*/g, "").length >= 2), "Give a name, or at least two letters of one");

export const NAME_HINT = "Any part of the name; * = any run of letters (e.g. Al* Smith)";

/** Whether something written has every word the player typed (`*` ends a word early), in any order. */
export function wordSearch(typed: string): (written: string) => boolean {
  const words = nameWords(typed).map((w) => new RegExp(`^${w.replace(/\*/g, ".*")}$`, "u"));
  return (written) => {
    const have = nameWords(written);
    return words.every((w) => have.some((n) => w.test(n)));
  };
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
