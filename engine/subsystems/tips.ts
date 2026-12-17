import { z } from "zod";
import type { EntityId } from "../model/ids";
import type { Resolver } from "../runtime/resolvers";
import { checkOneSource } from "./common";
import { MEDIA_ID, MEDIA_VOCABULARY, PUBLIC_APPEAL, TIPS, TIPS_VOCABULARY, TIP_CALL, TIP_LINE, TIP_NUMBER } from "./tips.vocab";
import type { SubsystemDef } from "./types";

/**
 * The tip line and public appeals (DESIGN §6.2). Tips come by themselves: when a `tip_call` ends,
 * the simulation puts it in the inbox (engine/runtime/tips.ts). Besides the story's there are
 * ordinary ones (generators/tip-line.ts), more of them after an appeal.
 *
 * A tip says who called, from what number, and what they said, and nothing about whether it is so.
 * It is never grounds for a court order: whoever called has to be found and interviewed first.
 */

export const TIP = "tip";

export const Tip = z.strictObject({
  /** The caller's number, or null when the line didn't get one. */
  from: z.string().nullable(),
  /** The name they gave, if any. Only text: it proves nothing. */
  name: z.string().nullable(),
  tip: z.string(),
  mentions: z.array(z.string()),
});

export const TIPS_SUBSYSTEM: SubsystemDef = {
  id: TIPS,
  label: "Tip line",
  desk: "public",
  vocabulary: TIPS_VOCABULARY,
  resolvers: {},
  evidence: {
    [TIP]: {
      label: "Tip",
      reference: true,
      testimony: true,
      data: Tip,
      columns: [
        { key: "tip", label: "Tip", format: "text" },
        { key: "name", label: "Name given", format: "name" },
        { key: "from", label: "Called from", format: "phone", showOwner: true },
        { key: "mentions", label: "Mentions", format: "entity" },
      ],
    },
  },
  checkEntity(e, _rules, err) {
    if (e.kind === "source" && e.attrs["sourceType"] === TIP_LINE && typeof e.attrs[TIP_NUMBER] !== "string") err(["attrs", TIP_NUMBER], "The tip line needs a number: callers' phone records show it");
  },
  checkCase(entities, _rules, err) {
    checkOneSource(entities, TIP_LINE, "tip line", err);
  },
  checkProvenance(i) {
    const call = i.events.find((e) => e.type === TIP_CALL);
    if (!call) return ["a tip must derive from a call to the tip line"];
    const out: string[] = [];
    if (i.request) out.push("nobody asks for a tip: it can't come from a request");
    if ((call.tEnd ?? call.t) > i.view.acquiredAt) out.push(`it was held before ${call.id} ended`);
    if (i.baked.entities.get(i.view.source)?.attrs["sourceType"] !== TIP_LINE) out.push(`${i.view.source} is not a tip line`);
    if (i.hidden.supports === undefined) out.push("a tip must say which facts it supports");
    return out;
  },
};

/** The appeal itself is an event: what it brings follows from the log. */
const mediaAppeal: Resolver = (input) => ({ evidence: [], reveals: [], happens: input.target ? [{ type: PUBLIC_APPEAL, actors: [], payload: { about: input.target.id as EntityId } }] : [] });

export const MEDIA: SubsystemDef = {
  id: MEDIA_ID,
  label: "Media",
  desk: "public",
  vocabulary: MEDIA_VOCABULARY,
  resolvers: { media_appeal: mediaAppeal },
  evidence: {},
};
