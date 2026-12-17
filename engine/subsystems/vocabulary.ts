import { ACCESS_LOGS_VOCABULARY } from "./access-logs.vocab";
import { ARREST_VOCABULARY } from "./arrest.vocab";
import { BUSINESS_RECORDS_VOCABULARY } from "./business-records.vocab";
import { CANVASS_VOCABULARY } from "./canvass.vocab";
import { CCTV_VOCABULARY } from "./cctv.vocab";
import { CORE_VOCABULARY } from "./core.vocab";
import { FINANCIAL_VOCABULARY } from "./financial.vocab";
import { INSTITUTIONAL_VOCABULARY } from "./institutional.vocab";
import { INTERVIEWS_VOCABULARY } from "./interviews.vocab";
import { LICENSES_VOCABULARY } from "./licenses.vocab";
import { LOCATION_VOCABULARY } from "./location-data.vocab";
import { PHONE_VOCABULARY } from "./phone.vocab";
import { PHYSICAL_VOCABULARY } from "./physical.vocab";
import { PLANNED_VOCABULARIES } from "./planned.vocab";
import { POLICE_VOCABULARY } from "./police.vocab";
import { PUBLIC_VOCABULARY } from "./public-records.vocab";
import { SEARCH_OPS_VOCABULARY } from "./search-ops.vocab";
import { SOCIAL_VOCABULARY } from "./social.vocab";
import { MEDIA_VOCABULARY, TIPS_VOCABULARY } from "./tips.vocab";
import { TRAVEL_VOCABULARY } from "./travel.vocab";
import { VEHICLES_VOCABULARY } from "./vehicles.vocab";
import type { AttrDef, EventTypeDef, LinkDef, Vocabulary } from "./vocab-types";

/**
 * Every name the engine registers, merged. A name is registered once, by its owner. What a case may
 * use is these and what is declared as data: ask its CaseVocabulary (case-vocabulary.ts).
 * Subsystems with code (resolvers, actions) are `IMPLEMENTED_SUBSYSTEMS`; the rest register only
 * their vocabulary until they are built (milestone 8).
 */

export const IMPLEMENTED_SUBSYSTEMS = ["cctv", "vehicles", "driver_licenses", "police_records", "public_records", "business_records", "access_logs", "phone", "location_data", "financial", "travel", "institutional", "field", "interviews", "canvass", "social", "media", "tips", "physical", "search_ops", "arrest"] as const;

export const VOCABULARIES: readonly Vocabulary[] = [
  CORE_VOCABULARY,
  CCTV_VOCABULARY,
  VEHICLES_VOCABULARY,
  LICENSES_VOCABULARY,
  POLICE_VOCABULARY,
  PUBLIC_VOCABULARY,
  BUSINESS_RECORDS_VOCABULARY,
  ACCESS_LOGS_VOCABULARY,
  PHONE_VOCABULARY,
  LOCATION_VOCABULARY,
  FINANCIAL_VOCABULARY,
  TRAVEL_VOCABULARY,
  INSTITUTIONAL_VOCABULARY,
  { owner: "field" },
  INTERVIEWS_VOCABULARY,
  CANVASS_VOCABULARY,
  SOCIAL_VOCABULARY,
  MEDIA_VOCABULARY,
  TIPS_VOCABULARY,
  PHYSICAL_VOCABULARY,
  SEARCH_OPS_VOCABULARY,
  ARREST_VOCABULARY,
  ...PLANNED_VOCABULARIES,
];

export interface Owned<T> {
  def: T;
  owner: string;
}

function merge<T>(pick: (v: Vocabulary) => Readonly<Record<string, T>> | undefined, what: string): ReadonlyMap<string, Owned<T>> {
  const out = new Map<string, Owned<T>>();
  for (const v of VOCABULARIES) {
    for (const [name, def] of Object.entries(pick(v) ?? {})) {
      const prev = out.get(name);
      if (prev) throw new Error(`${what} "${name}" is registered twice (by ${prev.owner} and ${v.owner})`);
      out.set(name, { def, owner: v.owner });
    }
  }
  return out;
}

export const EVENT_TYPE_REGISTRY = merge<EventTypeDef>((v) => v.eventTypes, "Event type");
export const LINK_REGISTRY = merge<LinkDef>((v) => v.links, "Link type");
export const SOURCE_TYPE_REGISTRY = merge<{ doc: string }>((v) => v.sourceTypes, "Source type");

export const ATTR_REGISTRY: readonly Owned<AttrDef>[] = VOCABULARIES.flatMap((v) => (v.attrs ?? []).map((def) => ({ def, owner: v.owner })));

for (const a of ATTR_REGISTRY) {
  if (a.def.identifier && !a.def.public) throw new Error(`Attribute "${a.def.name}" (${a.owner}) is an identifier, so it must be public`);
  const q = a.def.qualifiedBy;
  if (q !== undefined) {
    const qa = ATTR_REGISTRY.find((b) => b.def.name === q && a.def.kinds.every((k) => b.def.kinds.includes(k)));
    if (!a.def.identifier || !qa?.def.public) throw new Error(`Attribute "${a.def.name}" (${a.owner}): qualifiedBy needs an identifier and a public attribute "${q}" of the same kinds`);
  }
}

/** Every subsystem id a manifest may list: built ones and ones with only a vocabulary so far. */
export const KNOWN_SUBSYSTEMS: ReadonlySet<string> = new Set(VOCABULARIES.map((v) => v.owner).filter((o) => o !== "core"));

export function isImplemented(subsystem: string): boolean {
  return (IMPLEMENTED_SUBSYSTEMS as readonly string[]).includes(subsystem);
}

/** Edit distance, for "did you mean" hints. */
function distance(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]!;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j]!;
      dp[j] = Math.min(dp[j]! + 1, dp[j - 1]! + 1, prev + (a[i - 1]!.toLowerCase() === b[j - 1]!.toLowerCase() ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length]!;
}

/** ` (did you mean "x"?)` for the closest known name, or a short list of known names. */
export function suggest(name: string, known: Iterable<string>): string {
  const list = [...known].sort();
  let best: string | undefined;
  let bestD = Infinity;
  for (const k of list) {
    const d = distance(name, k);
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  }
  if (best !== undefined && bestD <= Math.max(2, Math.floor(name.length / 3))) return ` (did you mean "${best}"?)`;
  const lower = name.toLowerCase();
  const prefix = name.length >= 3 ? list.find((k) => k.toLowerCase().startsWith(lower) || lower.startsWith(k.toLowerCase())) : undefined;
  if (prefix) return ` (did you mean "${prefix}"?)`;
  return list.length <= 12 ? ` (known: ${list.join(", ")})` : "";
}
