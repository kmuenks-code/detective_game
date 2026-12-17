import { z } from "zod";
import { EntityId, EvId } from "./ids";
import { GameTime } from "./time";

/**
 * The player's notebook (DESIGN §6.6): questions still open or answered, and free notes, each
 * linked if the player likes to what they know and the records they hold. Flags, notes and tags on
 * single records are on the records themselves (`PlayerEvidenceEntry`). Player state only.
 */

export const NOTEBOOK_KINDS = ["question", "note"] as const;
export const NotebookKind = z.enum(NOTEBOOK_KINDS);
export type NotebookKind = z.infer<typeof NotebookKind>;

export const NotebookEntryId = z.string().regex(/^n\d+$/, 'Expected a notebook entry id like "n1"');
export type NotebookEntryId = z.infer<typeof NotebookEntryId>;

const fields = {
  kind: NotebookKind,
  text: z.string().trim().min(1, "Write something first"),
  /** People, places and things it is about: known entities. */
  entities: z.array(EntityId).default([]),
  /** Records it is about. */
  evidence: z.array(EvId).default([]),
  /** For a question: the answer, in the player's words. One without an answer is open. */
  answer: z.string().trim().min(1, "Write the answer").optional(),
};

const answerOk = (e: { kind: string; answer?: string | undefined }) => e.kind === "question" || e.answer === undefined;
const answerMessage = () => ({ message: "Only a question can have an answer", path: ["answer"] });

/** An entry as the player writes it (no id or time yet). */
export const NotebookEntryInput = z.strictObject(fields).refine(answerOk, answerMessage());
export type NotebookEntryInput = z.input<typeof NotebookEntryInput>;
export type NotebookEntryData = z.infer<typeof NotebookEntryInput>;

export const NotebookEntry = z.strictObject({ id: NotebookEntryId, at: GameTime, ...fields }).refine(answerOk, answerMessage());
export type NotebookEntry = z.infer<typeof NotebookEntry>;

/** One of the player's own words for sorting records. Spaces are tidied; case is kept but doesn't tell two tags apart. */
export const Tag = z
  .string()
  .transform((s) => s.replace(/\s+/g, " ").trim())
  .pipe(z.string().min(1, "A tag can't be empty").max(40, "A tag can be at most 40 characters"));

/** What the player put on one record. Every part is replaced together. */
export const RecordMarks = z.strictObject({
  flagged: z.boolean().default(false),
  notes: z.string().default(""),
  tags: z.array(Tag).default([]),
});
export type RecordMarks = z.infer<typeof RecordMarks>;
export type RecordMarksInput = z.input<typeof RecordMarks>;
