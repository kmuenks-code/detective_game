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
