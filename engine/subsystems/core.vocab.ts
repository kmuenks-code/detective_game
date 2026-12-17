import { z } from "zod";
import { ENTITY_KINDS, EntityId, LocId, Slug } from "../model/ids";
import { RELEASE, RELEASE_ATTR } from "../model/legal";
import { BUILDS } from "../model/person";
import { DEATH, DeathPayload } from "../model/death";
import { refIf, type EventTypeDef, type Vocabulary } from "./vocab-types";

/**
 * Engine-wide names: display attributes every entity may carry, physical descriptions, the
 * relationships knowledge and interviews read, and narrative event types (what happened between
 * people). Narrative events are seen by witnesses and cameras and known through knowledge; no
 * records subsystem projects them.
 */

const text = z.string().min(1);

/** Places its actors at `location` when it has one (a conversation by an unknown place has none). */
const colocated = (doc: string, extra: Partial<EventTypeDef> = {}): EventTypeDef => ({ presence: "colocated", doc, ...extra });

export const COVERS = "covers";
export const PART_OF = "part_of";
export const LIVES_AT = "lives_at";
export const PRIVATE = "private";
export const RELOCATED = "entity_relocated";
export const OUT_OF_AREA = "outOfArea";
export const OUT_OF_SIGHT = "outOfSight";
export const SPOKEN_AS = "spokenAs";
/** From a place to the point everyone passes on the way there. */
export const REACHED_BY = "reached_by";

/** Character attributes that describe a person in records. */
export const PERSON_ATTR = { height: "heightCm", weight: "weightKg", build: "build", address: "homeAddress" } as const;

export const CORE_VOCABULARY: Vocabulary = {
  owner: "core",
  attrs: [
    { name: "name", kinds: ENTITY_KINDS.filter((k) => k !== "character"), schema: text, public: true, doc: "Display name (places, organizations, things). Characters use their own `name` field." },
    { name: "description", kinds: ENTITY_KINDS, schema: text, public: true, doc: "What the player sees on the entity's card: a short neutral description." },
    { name: "note", kinds: ENTITY_KINDS, schema: text, doc: "Author's note. Never shown to the player and read by no subsystem." },
    { name: PRIVATE, kinds: ["location"], schema: z.boolean(), doc: "A home or another place not open to the public: a record of a whole area never mentions it, so it can't give it away." },
    { name: OUT_OF_AREA, kinds: ["character", "location"], schema: z.boolean(), doc: "Beyond every cell tower of the case. A person who lives there has no location records here; a place (where a bus goes) needs no tower." },
    { name: "address", kinds: ["location", "organization", "property"], schema: text, public: true, doc: "Street address." },
    // Descriptions are never public: the player learns them from records (a license, a report, footage).
    // Any left out are filled in when the case is baked (engine/bake/people.ts), for everyone alike.
    { name: PERSON_ATTR.height, kinds: ["character"], schema: z.number().int().min(50).max(250), doc: "Height in cm. Cameras report it as a band (short, average, tall)." },
    { name: PERSON_ATTR.weight, kinds: ["character"], schema: z.number().int().min(10).max(300), doc: "Weight in kg. Needs `heightCm`, and must fit `build` (body mass index under 21.5 is slight, 27.5 and up heavy)." },
    { name: PERSON_ATTR.build, kinds: ["character"], schema: z.enum(BUILDS), doc: "Body build, as a camera or witness would describe it." },
    { name: PERSON_ATTR.address, kinds: ["character"], schema: text, doc: "Home address as official records give it." },
    { name: "sourceType", kinds: ["source"], schema: Slug, doc: "What kind of record source this is (cctv, plate_reader, ...). Must be a registered source type." },
    {
      name: RELEASE_ATTR,
      kinds: ["source"],
      schema: z.enum(RELEASE),
      doc: "`open`: whoever keeps these records gives them to the police without more. `consent` (the default): someone must consent, or a court order them released. Only matters for records whose request needs a legal basis.",
    },
    { name: SPOKEN_AS, kinds: ["location"], schema: z.string().trim().min(1), doc: 'How people say the place in the middle of a sentence ("the road by the mill"), for what ordinary callers and neighbors say they saw there. Default: its name.' },
    { name: OUT_OF_SIGHT, kinds: ["source"], schema: z.boolean(), doc: "A visit doesn't show it (a doorbell camera across the street). Going from door to door does." },
    { name: "retention", kinds: ["source"], schema: Slug, doc: "World-rules retention key for this source (default: its sourceType). A key other than the default needs an override with an in-world reason." },
  ],
  links: {
    [COVERS]: { from: ["source"], to: ["location"], connects: true, doc: "A camera or reader records what happens at this place." },
    [PART_OF]: { from: ["location", "organization"], to: ["location", "organization"], single: true, doc: "A smaller place inside a larger one; a branch of an organization." },
    [REACHED_BY]: { from: ["location"], to: ["location"], single: true, connects: true, doc: "The only way to this place passes that point (a turn-off, a bridge), so a record of who passed there is grounds for going in here. Only for places with one way in: whoever passes there counts." },
    located_at: { from: ["organization", "object", "property"], to: ["location"], single: true, connects: true, doc: "Where an organization or thing is." },
    owned_by: { from: ["phone", "object", "social_account", "property", "source", "vehicle"], to: ["character", "organization"], single: true, connects: true, doc: "Who owns it." },
    [LIVES_AT]: { from: ["character"], to: ["location", "source"], single: true, doc: "Where they live: a place in the case, or just the cell tower whose area it is in. Their phone spends the night there. Drawn when left out." },
    owns: { from: ["character", "organization"], to: ["organization", "property", "object"], doc: "Ownership seen from the owner." },
    used_by: { from: ["phone", "vehicle", "object", "account", "social_account"], to: ["character"], connects: true, doc: "Who uses it day to day (not necessarily the owner)." },
    held_by: { from: ["account"], to: ["character", "organization"], single: true, connects: true, doc: "The account holder." },
    employed_by: { from: ["character"], to: ["organization"], doc: "Works for." },
    manages: { from: ["character"], to: ["organization"], doc: "Manages (a store, a business)." },
    sibling_of: { from: ["character"], to: ["character"], relation: { forward: "sibling", back: "sibling" }, doc: "Family." },
    parent_of: { from: ["character"], to: ["character"], relation: { forward: "parent", back: "child" }, doc: "Family." },
    ex_partner_of: { from: ["character"], to: ["character"], relation: { forward: "ex_partner", back: "ex_partner" }, doc: "Former partner." },
    friend_of: { from: ["character"], to: ["character"], relation: { forward: "friend", back: "friend" }, doc: "Friends." },
  },
  sourceTypes: {},
  eventTypes: {
    sighting: colocated("Someone sees someone or something at a place.", { requiresLocation: true }),
    trip: {
      presence: "movement",
      requiresLocation: true,
      payload: z.strictObject({ from: LocId, mode: Slug.optional() }),
      refs: (p) => refIf("from", p["from"]),
      occupantsHidden: true,
      doc: "A journey: actors leave `payload.from` at t and arrive at `location` at tEnd.",
    },
    [DEATH]: {
      presence: "colocated",
      payload: DeathPayload,
      refs: (p) => refIf("deceased", p["deceased"], true),
      doc: "Someone dies (`payload.deceased`, one of the actors). Whoever else is an actor was there. From then on they do, learn and answer nothing: interviews can't reach them, and their phone lies where it was unless the log moves it. `cause` is the author's note.",
    },
    [RELOCATED]: {
      presence: "movement",
      requiresLocation: true,
      payload: z.strictObject({ entity: EntityId, from: LocId.optional(), orderedBy: z.enum(["police"]).optional() }),
      refs: (p) => [...refIf("entity", p["entity"], true), ...refIf("from", p["from"])],
      doc: "An entity is moved (towed, carried) to `location`, optionally from `payload.from`. A vehicle moved with `orderedBy: \"police\"` was towed: the police have a record of it.",
    },
    source_outage: {
      presence: "remote",
      payload: z.strictObject({ reason: Slug.optional() }),
      doc: "A camera or reader records nothing during [t, tEnd] (broken, unplugged). Actors: the source. Pulls over the window get a gap record derived from this event.",
    },
    vehicle_parked: colocated("A vehicle stands at a place (with the people getting in or out of it).", { requiresLocation: true }),
    vehicle_taken: colocated("Someone takes a vehicle."),
    meeting: colocated("People meet in person.", { living: true }),
    conversation: colocated("People talk in person.", { living: true }),
    struggle: colocated("A physical fight or assault. Like any event at a place, it can leave `payload.scene`: what whoever goes in or searches there sees of it."),
    loading: colocated("Someone or something is loaded into a vehicle."),
    taken: colocated("Someone takes things (keys, a phone, a wallet)."),
    held: colocated("Someone is kept at a place against their will.", { living: true }),
    care: colocated("Someone looks after someone (food, first aid).", { living: true }),
    handoff: colocated("Something passes from one person to another.", { living: true }),
    pickup: colocated("Someone collects goods or a person at a place.", { living: true }),
    delivery: colocated("Goods are delivered to a place.", { living: true }),
    shopping: colocated("Someone shops at a place.", { living: true }),
    sale: colocated("Something is sold in person.", { living: true }),
    photograph: colocated("Someone takes photographs.", { living: true }),
    after_hours_presence: colocated("Someone stays at a workplace after closing.", { living: true }),
    search: colocated("Someone searches a place. `payload.scene` is what they left it looking like, for whoever goes in.", { living: true }),
    strike: colocated("An attack on someone (a case's escalation endpoint)."),
    document_prepared: colocated("Someone prepares a document or package. With the thing among the actors, `payload.contents` is what it says: shown once the police have it.", { living: true }),
    letter_received: colocated("Someone receives a letter.", { living: true }),
    announcement: colocated("An announcement made in person (a promotion, a schedule).", { living: true }),
    shift_missed: colocated("Someone fails to show up for a work shift (logged where they were expected)."),
    missed_appointment: colocated("Someone fails to show up somewhere they were expected."),
  },
};
