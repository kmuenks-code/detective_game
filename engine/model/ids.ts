import { z } from "zod";

/**
 * Namespaced ids: `<namespace>:<kind>.<slug>`.
 *
 *   namespace  `campaign` or `case-NNN`
 *   kind       one of ID_KINDS (tells you what the id points at)
 *   slug       lowercase words separated by dots, e.g. `van` or `stage.one`
 *
 * Examples: `case-000:char.owner`, `campaign:flag.suspect_charged`.
 */

export const ID_KINDS = [
  // entities
  "char",
  "loc",
  "veh",
  "phone",
  "acct",
  "org",
  "obj",
  "social",
  "prop",
  "src",
  // world data
  "evt",
  "fact",
  "ev",
  "act",
  "outcome",
  "rule",
  "sched",
  "ctr",
  "flag",
  "topic",
  "gen",
  "series",
] as const;
export type IdKind = (typeof ID_KINDS)[number];

const NAMESPACE = "campaign|case-\\d{3}";
const SLUG = "[a-z0-9_]+(?:\\.[a-z0-9_]+)*";

export const CASE_NAMESPACE_RE = /^case-\d{3}$/;
const ID_RE = new RegExp(`^(${NAMESPACE}):(${ID_KINDS.join("|")})\\.(${SLUG})$`);

export interface ParsedId {
  namespace: string;
  kind: IdKind;
  slug: string;
}

/** Splits an id into its parts, or returns null if it is not a well-formed id. */
export function parseId(id: string): ParsedId | null {
  const m = ID_RE.exec(id);
  if (!m) return null;
  return { namespace: m[1]!, kind: m[2] as IdKind, slug: m[3]! };
}

export function makeId(namespace: string, kind: IdKind, slug: string): string {
  const id = `${namespace}:${kind}.${slug}`;
  if (!parseId(id)) throw new Error(`Not a valid id: ${id}`);
  return id;
}

function kindsRegex(kinds: readonly IdKind[]): RegExp {
  return new RegExp(`^(?:${NAMESPACE}):(?:${kinds.join("|")})\\.${SLUG}$`);
}

function idMessage(kinds: readonly IdKind[]): string {
  const k = kinds.length === 1 ? `"${kinds[0]}"` : `one of ${kinds.map((x) => `"${x}"`).join(", ")}`;
  return `Expected an id like "case-000:${kinds[0]}.name" (namespace "campaign" or "case-NNN", kind ${k})`;
}

/** Unbranded id schema for a set of kinds. */
export function idOfKinds(kinds: readonly IdKind[]) {
  return z.string().regex(kindsRegex(kinds), idMessage(kinds));
}

/** Any well-formed id, of any kind. */
export const Id = z.string().regex(ID_RE, "Expected a namespaced id like \"case-000:kind.name\"");
export type Id = z.infer<typeof Id>;

export const CaseNamespace = z.string().regex(CASE_NAMESPACE_RE, 'Expected a case namespace like "case-000"');

// ---------- Branded ids, one per kind ----------

export const CharId = idOfKinds(["char"]).brand<"CharId">();
export type CharId = z.infer<typeof CharId>;
export const LocId = idOfKinds(["loc"]).brand<"LocId">();
export type LocId = z.infer<typeof LocId>;
export const SourceId = idOfKinds(["src"]).brand<"SourceId">();
export type SourceId = z.infer<typeof SourceId>;
export const EvtId = idOfKinds(["evt"]).brand<"EvtId">();
export type EvtId = z.infer<typeof EvtId>;
export const FactId = idOfKinds(["fact"]).brand<"FactId">();
export type FactId = z.infer<typeof FactId>;
export const EvId = idOfKinds(["ev"]).brand<"EvId">();
export type EvId = z.infer<typeof EvId>;
export const ActId = idOfKinds(["act"]).brand<"ActId">();
export type ActId = z.infer<typeof ActId>;
export const OutcomeId = idOfKinds(["outcome"]).brand<"OutcomeId">();
export type OutcomeId = z.infer<typeof OutcomeId>;
export const RuleId = idOfKinds(["rule"]).brand<"RuleId">();
export type RuleId = z.infer<typeof RuleId>;
export const SchedId = idOfKinds(["sched"]).brand<"SchedId">();
export type SchedId = z.infer<typeof SchedId>;
export const CtrId = idOfKinds(["ctr"]).brand<"CtrId">();
export type CtrId = z.infer<typeof CtrId>;
export const FlagId = idOfKinds(["flag"]).brand<"FlagId">();
export type FlagId = z.infer<typeof FlagId>;
export const TopicId = idOfKinds(["topic"]).brand<"TopicId">();
export type TopicId = z.infer<typeof TopicId>;
export const GenId = idOfKinds(["gen"]).brand<"GenId">();
export type GenId = z.infer<typeof GenId>;
export const SeriesId = idOfKinds(["series"]).brand<"SeriesId">();
export type SeriesId = z.infer<typeof SeriesId>;
export const VehId = idOfKinds(["veh"]).brand<"VehId">();
export type VehId = z.infer<typeof VehId>;

/**
 * Slugs that start with `gen.` are reserved for data the compiler generates
 * (`evt.gen.…`, `veh.gen.…`), so generated ids can never collide with authored ones.
 */
export const GENERATED_SLUG_PREFIX = "gen.";

export function isGeneratedId(id: string): boolean {
  const p = parseId(id);
  return p !== null && p.kind !== "gen" && p.slug.startsWith(GENERATED_SLUG_PREFIX);
}

// ---------- Entities ----------

export const ENTITY_KINDS = [
  "character",
  "location",
  "vehicle",
  "phone",
  "account",
  "organization",
  "object",
  "social_account",
  "property",
  "source",
] as const;
export type EntityKind = (typeof ENTITY_KINDS)[number];

/** The id kind every entity kind must use, so an id alone tells you what it refers to. */
export const ENTITY_ID_KIND: Readonly<Record<EntityKind, IdKind>> = {
  character: "char",
  location: "loc",
  vehicle: "veh",
  phone: "phone",
  account: "acct",
  organization: "org",
  object: "obj",
  social_account: "social",
  property: "prop",
  source: "src",
};

const ENTITY_ID_KINDS = Object.values(ENTITY_ID_KIND);

/** Any entity id (unbranded, so kind-specific ids such as CharId are assignable to it). */
export const EntityId = idOfKinds(ENTITY_ID_KINDS);
export type EntityId = z.infer<typeof EntityId>;

export function isEntityIdKind(kind: IdKind): boolean {
  return ENTITY_ID_KINDS.includes(kind);
}

/** Engine-level slug (subsystem ids, event types, resolver keys). Not namespaced. */
export const Slug = z.string().regex(/^[a-z][a-z0-9_]*$/, "Expected a lowercase slug like \"vehicle_pass\"");
export const SubsystemId = Slug.brand<"SubsystemId">();
export type SubsystemId = z.infer<typeof SubsystemId>;
