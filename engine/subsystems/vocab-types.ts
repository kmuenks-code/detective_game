import { z } from "zod";
import { CharId, parseId, type EntityKind } from "../model/ids";

/**
 * Checked vocabulary (DESIGN §9 milestone 4, §11.1): the names case data may use for event types,
 * entity attributes, link types and source types. Each name is registered by the subsystem that
 * reads it (its `owner`), so a typo can't silently hide evidence. Pure data: this file and the
 * `*.vocab.ts` files import nothing that projects evidence, so the model layer can read them.
 */

/**
 * Which actors an event physically places where (used by the physical-consistency check, by
 * cameras, and later by anything that asks "where was X at time t"):
 *   colocated  every placeable actor is at `location` during [t, tEnd]
 *   movement   actors are at `payload.from` at t and at `location` at tEnd
 *   remote     actors are not placed by this event (calls, texts, records)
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
  /** How many phones are among the actors (phone records and location data). */
  phones?: number;
  /** How many accounts are among the actors (bank records). */
  accounts?: number;
  /** Payload keys that hold what somebody is heard to say: text with entity tokens, checked like interview text. */
  said?: readonly string[];
  /** How many social accounts are among the actors. */
  socials?: number;
  /** How many vehicles are among the actors. */
  vehicles?: number;
  /** Ids inside the payload, so the loader can check they resolve. */
  refs?: (payload: Record<string, unknown>) => PayloadRef[];
  /**
   * Whether a camera covering the place can see the actors (default true). False for events that
   * exist only as network or paper records (a phone ping).
   */
  observable?: boolean;
  /** People in a vehicle that is also an actor ride inside it: cameras see the vehicle, not them. */
  occupantsHidden?: boolean;
  /** Only the living can take part: after someone's `death` event, one of these with them as an actor is an error. */
  living?: boolean;
  doc: string;
}

/**
 * Value formats that identify an entity across records (a plate, a person's name, a phone
 * number, the last digits of an account). An attribute marked with one is matched against evidence columns of the same
 * format. `name` is a character's own name: two people can share one, so it never proves identity.
 * Neither does `account`: thousands of cards end in the same four digits.
 */
export type IdentifierFormat = "plate" | "name" | "phone" | "account";

export interface AttrDef {
  name: string;
  /** Entity kinds that may carry it. */
  kinds: readonly EntityKind[];
  /** For sources: only these source types (`attrs.sourceType`). Omit for every source. */
  sourceTypes?: readonly string[];
  schema: z.ZodType;
  /** Shown to the player on the entity's card once they know the entity. */
  public?: boolean;
  /**
   * The value identifies the entity in records: evidence columns of this format match it (a known
   * vehicle's plate against plate reads and camera plates). Only for public attributes.
   */
  identifier?: IdentifierFormat;
  /**
   * For an identifier: another public attribute that scopes it (a plate is unique only within its
   * state). A record whose qualifier column has a value matches only when the values agree.
   */
  qualifiedBy?: string;
  doc: string;
}

export interface LinkDef {
  from: readonly EntityKind[];
  to: readonly EntityKind[];
  /**
   * Whoever or whatever it leads to is whose business the linked thing is (an owner, a user, the
   * place covered): a record about them is grounds for a court order on it (engine/runtime/legal.ts).
   */
  connects?: boolean;
  /** A thing has at most one of these (it is in one place, registered to one owner). */
  single?: boolean;
  /**
   * For links between people: what the first is to the second, and the second to the first, as an
   * official report words it ("parent", "child").
   */
  relation?: { forward: string; back: string };
  doc: string;
}

export interface Vocabulary {
  /** The subsystem that reads these names, or `core` (the engine itself: presence, knowledge, display). */
  owner: string;
  eventTypes?: Readonly<Record<string, EventTypeDef>>;
  attrs?: readonly AttrDef[];
  links?: Readonly<Record<string, LinkDef>>;
  /** Values of a source's `attrs.sourceType`. */
  sourceTypes?: Readonly<Record<string, { doc: string }>>;
}

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

/** A payload reference, if the key holds a string. */
export const refIf = (key: string, v: unknown, mustBeActor = false): PayloadRef[] => {
  const id = str(v);
  return id ? [{ key, id, mustBeActor }] : [];
};

/**
 * Someone a record names: a character, or plain text for a person who isn't in the case (the
 * background customers of a pharmacy). Either way a record shows only the name.
 */
export const Party = z.union([CharId, z.string().trim().min(1)]);

/** The reference in a `Party`, if it is a character rather than plain text. */
export const partyRef = (key: string, v: unknown): PayloadRef[] => (typeof v === "string" && parseId(v) ? refIf(key, v) : []);

/** Payload references for every string in an array. */
export const refsIn = (key: string, v: unknown): PayloadRef[] =>
  Array.isArray(v) ? v.flatMap((x, i) => refIf(`${key}.${i}`, x)) : [];
