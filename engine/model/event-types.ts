import type { WorldEvent } from "./event";
import { parseId, type IdKind } from "./ids";
import { EVENT_TYPE_REGISTRY } from "../subsystems/vocabulary";
import type { EventTypeDef, Presence } from "../subsystems/vocab-types";

/**
 * Event types and where events put their actors. Types are registered by the subsystems that read
 * them (engine/subsystems/*.vocab.ts); an unregistered type is a load error.
 */

export type { EventTypeDef, PayloadRef, Presence } from "../subsystems/vocab-types";

export const EVENT_TYPES: Readonly<Record<string, EventTypeDef>> = Object.fromEntries([...EVENT_TYPE_REGISTRY].map(([name, o]) => [name, o.def]));

/** Where a movement event's actors start: `payload.from`. */
export const MOVEMENT_FROM = "from";

export function eventTypeDef(type: string): EventTypeDef | undefined {
  return EVENT_TYPES[type];
}

/** The subsystem that registered an event type (`core` for engine-wide types). */
export function eventTypeOwner(type: string): string | undefined {
  return EVENT_TYPE_REGISTRY.get(type)?.owner;
}

export function presenceOf(type: string): Presence {
  return EVENT_TYPES[type]?.presence ?? "colocated";
}

/** Entity id kinds that have a physical position. Organizations, accounts, sources... don't. */
export const PLACEABLE_ID_KINDS: readonly IdKind[] = ["char", "veh", "phone", "obj"];

export function isPlaceable(id: string): boolean {
  const k = parseId(id)?.kind;
  return k !== undefined && PLACEABLE_ID_KINDS.includes(k);
}

/** "Entity X was at location L during [t, tEnd]", derived from one event. */
export interface Placement {
  entity: string;
  location: string;
  t: number;
  tEnd: number;
  eventId: string;
}

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

/** Where an event puts each of its placeable actors. */
export function placementsOf(e: Pick<WorldEvent, "id" | "type" | "t" | "tEnd" | "actors" | "location" | "payload">): Placement[] {
  const presence = presenceOf(e.type);
  if (presence === "remote" || !e.location) return [];
  const end = e.tEnd ?? e.t;
  const out: Placement[] = [];
  for (const entity of e.actors) {
    if (!isPlaceable(entity)) continue;
    if (presence === "colocated") {
      out.push({ entity, location: e.location, t: e.t, tEnd: end, eventId: e.id });
    } else {
      const from = str(e.payload[MOVEMENT_FROM]);
      if (from) out.push({ entity, location: from, t: e.t, tEnd: e.t, eventId: e.id });
      out.push({ entity, location: e.location, t: end, tEnd: end, eventId: e.id });
    }
  }
  return out;
}
