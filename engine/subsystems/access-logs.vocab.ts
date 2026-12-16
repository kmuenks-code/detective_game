import { z } from "zod";
import { Slug } from "../model/ids";
import { Party, partyRef, type Vocabulary } from "./vocab-types";

export const ACCESS_LOGS = "access_logs";
export const ACCESS_LOG = "access_log";
export const ACCESS = "access";
export const SYSTEMS = "systems";

export const ACCESS_LOGS_VOCABULARY: Vocabulary = {
  owner: ACCESS_LOGS,
  attrs: [
    {
      name: SYSTEMS,
      kinds: ["source"],
      sourceTypes: [ACCESS_LOG],
      schema: z.array(Slug).min(1),
      doc: "The systems this log covers (alarm, badge, register...). It holds every `access` event of those systems at the places it `covers`.",
    },
  ],
  sourceTypes: { [ACCESS_LOG]: { doc: "An alarm, badge or login system's log of who used it and when." } },
  eventTypes: {
    [ACCESS]: {
      presence: "colocated",
      living: true,
      requiresLocation: true,
      payload: z.strictObject({ system: Slug, action: Slug, user: Party.optional() }),
      refs: (p) => partyRef("user", p["user"]),
      doc: "Someone uses a system that logs its users: an alarm armed or disarmed, a badge swiped, a login. `system` and `action` are slugs (alarm / disarm). The log shows `user`, or else the first character actor: whose code, badge or account it was.",
    },
  },
};
