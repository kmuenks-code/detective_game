import type { BakedCase } from "../bake/bake";
import type { ActionDef } from "../model/action";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import type { EvidenceView, Relevance } from "../model/evidence";
import type { EntityId, EvtId, LocId } from "../model/ids";
import type { TimeWindow } from "../model/state";
import type { GameTime } from "../model/time";

/**
 * Resolvers turn a completed action (or an arrived records request) into what the player gets:
 * evidence projected from the world event log, and entities they learn exist. Each action names
 * its resolver with `resolve`. Resolvers are generic: no case ids, no case text.
 *
 * Milestone 3 ships only resolvers that produce no evidence. Evidence-producing resolvers arrive
 * with their subsystems (CCTV and plate readers at milestone 4, through the SubsystemDef contract).
 */

export interface ResolverInput {
  action: ActionDef;
  target?: Entity | Character | undefined;
  window?: TimeWindow | undefined;
  /** When the action completed (for records requests: when the request was filed). */
  requestedAt: GameTime;
  /** Now: when the results are produced (later than `requestedAt` for async requests). */
  now: GameTime;
  /**
   * For a target with a retention rule: the oldest moment it still held records when the request
   * was filed (`requestedAt − retention`). Anything earlier was overwritten before the player asked.
   */
  retainedFrom?: GameTime | undefined;
}

/** Read-only view of the world for resolvers. Hidden data: resolvers run inside the engine only. */
export interface ResolverWorld {
  readonly baked: BakedCase;
  /** Every event that has happened by now, baked and appended, sorted by time then id. */
  events(): readonly WorldEvent[];
  entity(id: string): Entity | Character | undefined;
  /** Current location of an entity, after relocations. */
  entityLocation(id: string): LocId | undefined;
}

/** One evidence item as a resolver produces it. The engine assigns its id and acquisition time. */
export interface EvidenceDraft {
  view: Omit<EvidenceView, "id" | "acquiredAt">;
  derivedFrom: EvtId[];
  relevance: Relevance;
}

export interface ResolverOutput {
  evidence: EvidenceDraft[];
  /** Entities the player now knows exist. */
  reveals: EntityId[];
  /** Where the player has now seen things (on-site actions at a thing go to its last known place). */
  locates?: { entity: EntityId; location: LocId }[];
}

export type Resolver = (input: ResolverInput, world: ResolverWorld) => ResolverOutput;

const nothing: Resolver = () => ({ evidence: [], reveals: [] });

/**
 * Visiting a place shows the player what is there now: sources (cameras) that cover it, and
 * things (vehicles, objects) currently at it. People are not placed until interviews (milestone 7).
 */
const visit: Resolver = (input, world) => {
  const loc = input.target?.id as LocId | undefined;
  if (!loc) return { evidence: [], reveals: [] };
  const reveals = new Set<string>();
  const locates: { entity: EntityId; location: LocId }[] = [];
  for (const e of world.baked.entities.values()) {
    if (e.kind === "character") continue;
    if (e.links.some((l) => l.rel === "covers" && l.to === loc)) reveals.add(e.id);
    if (world.entityLocation(e.id) === loc) {
      reveals.add(e.id);
      locates.push({ entity: e.id as EntityId, location: loc });
    }
  }
  locates.sort((x, y) => (x.entity < y.entity ? -1 : x.entity > y.entity ? 1 : 0));
  return { evidence: [], reveals: [...reveals].sort() as EntityId[], locates };
};

/** Built-in resolvers by key. */
const BUILTIN: Readonly<Record<string, Resolver>> = {
  visit,
  /** Interviews (topics, stance, disclosure) are milestone 7. For now an interview only takes time. */
  interview: nothing,
  /** Placeholder until the CCTV subsystem (milestone 4): the request is filed and comes back empty. */
  cctv_pull: nothing,
  /** Placeholder until media appeals and the tip line (milestone 8). */
  media_appeal: nothing,
};

export function isResolverKey(key: string): boolean {
  return Object.hasOwn(BUILTIN, key);
}

/** Built-ins with optional replacements (tests stand in evidence-producing resolvers this way). */
export function resolverTable(extra: Readonly<Record<string, Resolver>> = {}): Readonly<Record<string, Resolver>> {
  return { ...BUILTIN, ...extra };
}
