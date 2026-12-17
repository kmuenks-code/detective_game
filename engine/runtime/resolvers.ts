import type { BakedCase } from "../bake/bake";
import type { ActionDef } from "../model/action";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import type { EvidenceView, Relevance } from "../model/evidence";
import type { CharId, EntityId, EvtId, FactId, LocId } from "../model/ids";
import type { ResultNote, TimeWindow } from "../model/state";
import type { GameTime } from "../model/time";
import { SUBSYSTEM_RESOLVERS } from "../subsystems/registry";

/**
 * Resolvers turn a completed action (or an arrived records request) into what the player gets:
 * evidence projected from the world event log, and entities they learn exist. Each action names
 * its resolver with `resolve`; every resolver belongs to a subsystem (engine/subsystems). They are
 * generic: no case ids, no case text.
 */

export interface ResolverInput {
  action: ActionDef;
  target?: Entity | Character | undefined;
  /** The second thing, for an action that compares two. */
  against?: Entity | Character | undefined;
  /** The `seq` of the action, for the ids of what it makes happen (`actionEventId`). */
  seq: number;
  window?: TimeWindow | undefined;
  /** The action's query values, already checked against its query schema. */
  query?: Readonly<Record<string, unknown>> | undefined;
  /** When the action completed (for records requests: when the request was filed). */
  requestedAt: GameTime;
  /** Now: when the results are produced (later than `requestedAt` for async requests). */
  now: GameTime;
  /**
   * For a target with a retention rule: the oldest moment it still held records when the request
   * was filed (`requestedAt − retention`). Anything earlier was overwritten before the player asked.
   */
  retainedFrom?: GameTime | undefined;
  /** Entities the player knows now (a camera names only faces the player would recognize). */
  known: ReadonlySet<string>;
  /** What the police hold already (`PlayerState.held`). */
  held: ReadonlySet<string>;
  /** Whether the player already has a record of this kind of an event, got on the same basis. */
  already(subtype: string, eventId: string): boolean;
  /** Whether the police can lay hands on someone now. */
  reachable(who: CharId): "yes" | "no" | "custody";
  /** The records cited for it, with the facts they really support. Hidden: improper ones support none. */
  cited(): readonly { id: string; supports: readonly string[] }[];
}

/** Read-only view of the world for resolvers. Hidden data: resolvers run inside the engine only. */
export interface ResolverWorld {
  readonly baked: BakedCase;
  /** Every event that has happened by now, baked and appended, sorted by time then id. */
  events(): readonly WorldEvent[];
  entity(id: string): Entity | Character | undefined;
  /** Current location of an entity, after relocations. */
  entityLocation(id: string): LocId | undefined;
  /** How long a source keeps records (world rules after overrides), if it has a retention rule. */
  retentionOf(e: Entity | Character): number | undefined;
}

/** One evidence item as a resolver produces it. The engine assigns its id and acquisition time. */
export interface EvidenceDraft {
  view: Omit<EvidenceView, "id" | "acquiredAt" | "legalBasis" | "consentBy">;
  derivedFrom: EvtId[];
  relevance: Relevance;
  /** Entities the record identifies (hidden; `hasEvidenceMatching.shows` tests it). */
  identifies?: EntityId[];
  /** The facts the record supports, if not all its events' (see EvidenceHidden.supports). */
  supports?: FactId[];
}

export interface ResolverOutput {
  evidence: EvidenceDraft[];
  /** Entities the player now knows exist. */
  reveals: EntityId[];
  /**
   * Where the player has now seen things (on-site actions at a thing go to its last known place).
   * `asOf`: a record only says where it was then, which is no news to someone who has been there since.
   */
  locates?: { entity: EntityId; location: LocId; asOf?: GameTime }[];
  /** A place the player has looked round: what they thought was there, and `locates` doesn't name, has gone. */
  lookedRound?: LocId;
  /** Ordinary background events the evidence derives from that were made for this request: they join the world log. */
  background?: WorldEvent[];
  /** What the action itself makes happen in the world (an appeal goes out). The engine logs it, now. */
  happens?: (Pick<WorldEvent, "type" | "actors" | "payload"> & { location?: LocId })[];
  /** Things the police take with them, or took a sample of. */
  takes?: EntityId[];
  /** People the player finds in person. */
  finds?: CharId[];
  /** Someone is under arrest from now on. */
  arrests?: CharId;
  /** Things about the results that aren't evidence (overwritten records, a search too broad). */
  notes?: ResultNote[];
}

/** The id of the n-th event (from 1) an action makes happen, so its records can derive from it. */
export const actionEventId = (world: Pick<ResolverWorld, "baked">, seq: number, n = 1): EvtId => `${world.baked.manifest.id}:evt.gen.action.${seq}_${n}` as EvtId;

export type Resolver = (input: ResolverInput, world: ResolverWorld) => ResolverOutput;

export function isResolverKey(key: string): boolean {
  return Object.hasOwn(SUBSYSTEM_RESOLVERS, key);
}

/** The registered resolvers, with optional replacements (tests stand in for subsystems this way). */
export function resolverTable(extra: Readonly<Record<string, Resolver>> = {}): Readonly<Record<string, Resolver>> {
  const out: Record<string, Resolver> = {};
  for (const [k, r] of Object.entries(SUBSYSTEM_RESOLVERS)) out[k] = r.resolver;
  return { ...out, ...extra };
}
