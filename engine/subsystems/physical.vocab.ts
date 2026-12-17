import { z } from "zod";
import type { EventTypeDef, Vocabulary } from "./vocab-types";

export const PHYSICAL = "physical";

/** Resolver key of taking a sample: the person has to be there for it (engine/runtime/sim.ts). */
export const SAMPLE_RESOLVER = "reference_sample";

/** A thing in a vehicle: only a search of the vehicle turns it up. */
export const INSIDE = "inside";
/** Where a trace comes from. Hidden, and never a tie a court's answer could give away. */
export const CAME_FROM = "came_from";
/** A thing nobody notices without searching the place it is at. */
export const NEEDS_SEARCH = "needsSearch";

/** Payload key of any event at a place: what it left there to be seen. Shown to whoever goes in. */
export const SCENE = "scene";
/** Payload key of any event with an object among its actors (or a phone and no object): the state it is found in. */
export const CONDITION = "condition";
/** Payload key of `document_prepared`: what the document says. Shown once the police have it. */
export const CONTENTS = "contents";

/** What the police did, logged by the engine when the player does it. */
export const POLICE_ACT = {
  entered: "police_entry",
  searched: "police_search",
  collected: "item_collected",
  sampled: "sample_taken",
  compared: "lab_comparison",
} as const;

/** Police work places nobody and no camera looks for it: it is what its records derive from. */
export const policeWork = (doc: string, payload: z.ZodType = z.strictObject({})): EventTypeDef => ({
  presence: "remote",
  observable: false,
  payload,
  doc: `${doc} Logged by the engine, never authored.`,
});

export const PHYSICAL_VOCABULARY: Vocabulary = {
  owner: PHYSICAL,
  attrs: [
    { name: NEEDS_SEARCH, kinds: ["object", "phone"], schema: z.boolean(), doc: "Nobody notices it without searching the place it is at: a visit, or going in, doesn't show it." },
  ],
  links: {
    [INSIDE]: { from: ["object", "phone"], to: ["vehicle"], single: true, doc: "In the vehicle (a glovebox, a trunk): only a search of the vehicle turns it up. It is wherever the vehicle is, so it needs no `initialLocation`." },
    [CAME_FROM]: { from: ["object"], to: ["character", "vehicle", "phone", "object"], single: true, doc: "What a trace or a broken piece comes from (blood from a person, a paint chip from a car). The lab finds it by comparing the two. Hidden: no record and no court's answer gives it away." },
  },
  eventTypes: {
    [POLICE_ACT.entered]: policeWork("The police go into a private place."),
    [POLICE_ACT.searched]: policeWork("The police search a place or a vehicle."),
    [POLICE_ACT.collected]: policeWork("The police take a thing with them."),
    [POLICE_ACT.sampled]: policeWork("The police take a sample from a person, or from a vehicle's paint."),
    [POLICE_ACT.compared]: policeWork("The lab compares two things."),
  },
};
