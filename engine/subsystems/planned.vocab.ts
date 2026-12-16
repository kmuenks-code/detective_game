import { z } from "zod";
import { FactId } from "../model/ids";
import { refsIn, type EventTypeDef, type Vocabulary } from "./vocab-types";

/**
 * Names for Tier 1 subsystems that are not built yet (milestone 8). Registering them now keeps
 * every name checked: a case may use them, and `case:check` lists them as "awaiting subsystem".
 * When a subsystem is built, its vocabulary moves into its SubsystemDef.
 */

const remote = (doc: string): EventTypeDef => ({ presence: "remote", doc });
const text = z.string().min(1);

export const PLANNED_VOCABULARIES: readonly Vocabulary[] = [
  {
    owner: "public_records",
    attrs: [
      { name: "county", kinds: ["location", "property"], schema: text, public: true, doc: "County, for deeds and permits." },
      { name: "state", kinds: ["property"], schema: text, public: true, doc: "State, for deeds." },
      { name: "titleHolder", kinds: ["property"], schema: text, doc: "Who holds title (as the deed records it)." },
    ],
    links: {
      parcel_of: { from: ["property"], to: ["location"], doc: "The land parcel a place stands on." },
    },
    eventTypes: {
      license_status_change: remote("A professional license changes status."),
      property_purchase: remote("A property is bought (a deed is recorded)."),
    },
  },
  {
    owner: "social",
    eventTypes: {
      social_post: remote("A post on a social platform."),
      posts_deleted: remote("Posts are deleted."),
    },
  },
  {
    owner: "tips",
    eventTypes: {
      tip_call: {
        presence: "remote",
        payload: z.strictObject({ claim: text.optional(), claims: z.array(FactId).default([]) }),
        refs: (p) => refsIn("claims", p["claims"]),
        doc: "Someone phones the tip line. `claims` are the facts the tip asserts (true, mistaken or false); `claim` is the author's summary.",
      },
    },
  },
  { owner: "search_ops", eventTypes: {} },
  { owner: "physical", eventTypes: {} },
];
