import { z } from "zod";
import type { WorldEvent } from "./event";
import { EntityId, LocId, Slug, VehId, parseId, type IdKind } from "./ids";

/**
 * Registry of generic world-event types. Each type declares:
 *
 *  - `presence`: which actors the event physically places where (used by the physical-consistency
 *    check, and later by anything that asks "where was X at time t"):
 *      colocated  every placeable actor is at `location` during [t, tEnd]   (the default)
 *      movement   actors are at `payload.from` at t and at `location` at tEnd
 *      remote     actors are not placed by this event (calls, texts)
 *  - `payload`: an optional schema for `payload`.
 *  - `refs`: ids inside the payload, so the loader can check they resolve.
 *
 * Types not listed here are allowed and treated as `colocated`; `case:check` lists them so typos
 * stand out. Presence is never inferred from links: a phone is placed only by events it's in.
 */

export type Presence = "colocated" | "movement" | "remote";

export interface PayloadRef {
  /** Path inside `payload`. */
  key: string;
  id: string;
  /** The id must also be one of the event's actors. */
  mustBeActor?: boolean;
}

export interface EventTypeDef {
  presence: Presence;
  /** Movement types and the like need a `location`. */
  requiresLocation?: boolean;
  payload?: z.ZodType;
  refs?: (payload: Record<string, unknown>) => PayloadRef[];
}

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const refIf = (key: string, v: unknown, mustBeActor = false): PayloadRef[] => {
  const id = str(v);
  return id ? [{ key, id, mustBeActor }] : [];
};

export const EVENT_TYPES: Readonly<Record<string, EventTypeDef>> = {
  /**
   * A vehicle passes a point (seen by cameras, plate readers, witnesses). Plate, color and body
   * type come from the vehicle entity, never from the payload, so every record agrees.
   */
  vehicle_pass: {
    presence: "colocated",
    requiresLocation: true,
    payload: z.strictObject({ vehicle: VehId, direction: Slug.optional() }),
    refs: (p) => refIf("vehicle", p["vehicle"], true),
  },
  vehicle_parked: { presence: "colocated", requiresLocation: true },
  sighting: { presence: "colocated", requiresLocation: true },
  /** A journey: actors leave `payload.from` at t and arrive at `location` at tEnd. */
  trip: {
    presence: "movement",
    requiresLocation: true,
    payload: z.strictObject({ from: LocId, mode: Slug.optional() }),
    refs: (p) => refIf("from", p["from"]),
  },
  /** An entity is moved (towed, carried) to `location`, optionally from `payload.from`. */
  entity_relocated: {
    presence: "movement",
    requiresLocation: true,
    payload: z.strictObject({ entity: EntityId, from: LocId.optional() }),
    refs: (p) => [...refIf("entity", p["entity"], true), ...refIf("from", p["from"])],
  },
  call: { presence: "remote" },
  text: { presence: "remote" },
};

export function eventTypeDef(type: string): EventTypeDef | undefined {
  return EVENT_TYPES[type];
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
      const from = str(e.payload["from"]);
      if (from) out.push({ entity, location: from, t: e.t, tEnd: e.t, eventId: e.id });
      out.push({ entity, location: e.location, t: end, tEnd: end, eventId: e.id });
    }
  }
  return out;
}
