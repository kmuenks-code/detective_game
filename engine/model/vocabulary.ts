import { z } from "zod";
import { ENTITY_KINDS, Slug } from "./ids";

/**
 * Vocabulary declared as data: the simple event types, relationships, attributes and kinds of
 * record a case (or its setting) needs and the engine doesn't have. The same format is used by the
 * shared list in `rules/vocabulary.json`, and by the `vocabulary/` folder of a case or a setting.
 *
 * A declared name is checked exactly like a built-in one (engine/load/vocabulary-check.ts). What
 * can't be declared: events that move things, source types, and records that need their own
 * request. Those are subsystem code, written once for every case.
 */

const text = z.string().trim().min(1);

/** A name inside a payload, or an attribute: `serialNumber`. */
export const FieldName = z.string().regex(/^[a-z][A-Za-z0-9_]*$/, 'Expected a field name like "serialNumber"');

const Options = z.array(Slug).min(1).refine((o) => new Set(o).size === o.length, { message: "The same option is listed twice" });

/** One value in a declared event type's payload. */
export const DeclaredField = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("text"), optional: z.boolean().default(false) }),
  z.strictObject({ type: z.literal("number"), optional: z.boolean().default(false) }),
  /** One of a fixed list of slugs. */
  z.strictObject({ type: z.literal("enum"), options: Options, optional: z.boolean().default(false) }),
  /** A character's id, or plain text for someone who isn't in the case. Records show the name either way. */
  z.strictObject({ type: z.literal("person"), optional: z.boolean().default(false) }),
  /** The id of something in the case, of one of these kinds. Records can't show it. */
  z.strictObject({ type: z.literal("entity"), kinds: z.array(z.enum(ENTITY_KINDS)).min(1), optional: z.boolean().default(false) }),
]);
export type DeclaredField = z.infer<typeof DeclaredField>;

export const EventTypeDecl = z.strictObject({
  name: Slug,
  doc: text,
  /** `colocated`: everyone in it is at its location. `remote`: it places nobody (a call, a filing). */
  presence: z.enum(["colocated", "remote"]).default("colocated"),
  requiresLocation: z.boolean().default(false),
  /** Whether a camera at the place can see it. */
  observable: z.boolean().default(true),
  /** Only the living can take part in it (see the `death` event). */
  living: z.boolean().default(false),
  payload: z.record(FieldName, DeclaredField).default({}),
});
export type EventTypeDecl = z.infer<typeof EventTypeDecl>;

export const LinkTypeDecl = z.strictObject({
  name: Slug,
  doc: text,
  from: z.array(z.enum(ENTITY_KINDS)).min(1),
  to: z.array(z.enum(ENTITY_KINDS)).min(1),
  /** Whoever it leads to is whose business the linked thing is (see LinkDef.connects). */
  connects: z.boolean().default(false),
  /** A thing has at most one of these. */
  single: z.boolean().default(false),
  /** Between people: what the first is to the second, and the second to the first, as a report words it. */
  relation: z.strictObject({ forward: Slug, back: Slug }).optional(),
});
export type LinkTypeDecl = z.infer<typeof LinkTypeDecl>;

export const AttributeDecl = z
  .strictObject({
    name: FieldName,
    doc: text,
    kinds: z.array(z.enum(ENTITY_KINDS)).min(1),
    type: z.enum(["text", "number", "boolean", "enum"]),
    options: Options.optional(),
    /** Shown on the entity's card once the player knows the entity. */
    public: z.boolean().default(false),
  })
  .refine((a) => (a.type === "enum") === (a.options !== undefined), { message: '`options` goes with type "enum"', path: ["options"] });
export type AttributeDecl = z.infer<typeof AttributeDecl>;

/** What a column shows besides the payload: who did it, and when it ended. */
export const RECORD_DOER = "doer";
export const RECORD_END = "end";

export const RecordKindDecl = z.strictObject({
  name: Slug,
  doc: text,
  /** The event type it is a record of. One kind of record per event type. */
  event: Slug,
  /** Who keeps it: a business (a source that `keeps` it), or the public registers (public_records). */
  keptBy: z.enum(["business", "public"]).default("business"),
  /** A plain lookup, which a court takes no grounds from (EvidenceSpec.reference). */
  reference: z.boolean().default(false),
  /** What one record is called ("Guest register entry"). */
  label: text,
  /** In order. `from` is a payload field, `doer` (the first person among the actors) or `end` (tEnd). */
  columns: z
    .array(z.strictObject({ from: FieldName, label: text }))
    .min(1)
    .refine((c) => new Set(c.map((x) => x.from)).size === c.length, { message: "The same value is shown twice" }),
});
export type RecordKindDecl = z.infer<typeof RecordKindDecl>;

/** The collections of a vocabulary file. */
export const VOCABULARY_COLLECTIONS = { eventTypes: EventTypeDecl, linkTypes: LinkTypeDecl, attributes: AttributeDecl, recordKinds: RecordKindDecl } as const;

/** `rules/vocabulary.json`: the names every case can use. */
export const VocabularyFile = z.strictObject({
  eventTypes: z.array(EventTypeDecl).default([]),
  linkTypes: z.array(LinkTypeDecl).default([]),
  attributes: z.array(AttributeDecl).default([]),
  recordKinds: z.array(RecordKindDecl).default([]),
});
export type VocabularyFile = z.infer<typeof VocabularyFile>;
