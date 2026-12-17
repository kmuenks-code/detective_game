import { z } from "zod";
import { CANVASS_EVENT } from "./canvass.vocab";
import { INTERVIEW, INTERVIEWS_VOCABULARY } from "./interviews.vocab";
import type { SubsystemDef } from "./types";

/**
 * Interviews (DESIGN §6.4). An interview is a conversation, not a request: the simulation opens it
 * and the player asks, presses and shows records with their own commands (engine/runtime/interview.ts
 * decides the answers). What a person tells becomes a `statement` record.
 *
 * A statement says who said what, and nothing about whether it is so: a lie, an honest mistake and
 * the truth look the same and carry the same reliability.
 */

export const INTERVIEWS_ID = "interviews";
export const STATEMENT = "statement";

/** The resolver key of actions that open an interview when aimed at a person. */
export const INTERVIEW_RESOLVER = "interview";

/** World-rules `actionTimes` keys. */
export const INTERVIEW_TIMES = { question: "interview_question", attempt: "interview_attempt" } as const;

export const Statement = z.strictObject({
  speaker: z.string(),
  /** What they were asked, or null for what they said unasked. */
  question: z.string().nullable(),
  statement: z.string(),
  /** Everyone and everything the statement names. */
  mentions: z.array(z.string()),
});

export const INTERVIEWS: SubsystemDef = {
  id: INTERVIEWS_ID,
  label: "Interviews",
  desk: "people",
  vocabulary: INTERVIEWS_VOCABULARY,
  // Aimed at a person, the simulation holds the conversation instead of calling this.
  resolvers: { [INTERVIEW_RESOLVER]: () => ({ evidence: [], reveals: [] }) },
  evidence: {
    [STATEMENT]: {
      label: "Statement",
      testimony: true,
      data: Statement,
      columns: [
        { key: "speaker", label: "Said by", format: "entity", aside: true },
        { key: "statement", label: "Statement", format: "text" },
        { key: "question", label: "Asked", format: "text" },
        { key: "mentions", label: "Mentions", format: "entity" },
      ],
      about: [{ subject: "speaker", fields: { statements: { columns: ["statement"] } } }],
    },
  },
  checkProvenance(i) {
    const talk = i.events.find((e) => e.type === INTERVIEW || e.type === CANVASS_EVENT);
    if (!talk) return ["a statement must derive from an interview or a canvass"];
    const problems: string[] = [];
    if (!(talk.actors as readonly string[]).includes(i.view.source)) problems.push(`it comes from ${i.view.source}, who wasn't interviewed`);
    if (i.view.data["speaker"] !== i.view.source) problems.push("its speaker must be its source");
    if (i.hidden.supports === undefined) problems.push("a statement must say which facts it supports");
    return problems;
  },
};
