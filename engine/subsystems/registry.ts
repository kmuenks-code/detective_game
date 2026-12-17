import type { Resolver } from "../runtime/resolvers";
import { ACCESS_LOGS_SUBSYSTEM } from "./access-logs";
import { ARREST_SUBSYSTEM } from "./arrest";
import { BUSINESS_RECORDS_SUBSYSTEM } from "./business-records";
import type { CaseVocabulary } from "./case-vocabulary";
import { CCTV_SUBSYSTEM } from "./cctv";
import { DESKS } from "./desks";
import { CANVASS_SUBSYSTEM } from "./canvass";
import { FIELD } from "./field";
import { FINANCIAL_SUBSYSTEM } from "./financial";
import { INSTITUTIONAL_SUBSYSTEM } from "./institutional";
import { INTERVIEWS } from "./interviews";
import { LICENSES_SUBSYSTEM } from "./licenses";
import { LOCATION_SUBSYSTEM } from "./location-data";
import { PHONE_SUBSYSTEM } from "./phone";
import { PHYSICAL_SUBSYSTEM } from "./physical";
import { POLICE_SUBSYSTEM } from "./police";
import { PUBLIC_SUBSYSTEM } from "./public-records";
import { SEARCH_OPS_SUBSYSTEM } from "./search-ops";
import { SOCIAL_SUBSYSTEM } from "./social";
import { MEDIA, TIPS_SUBSYSTEM } from "./tips";
import { TRAVEL_SUBSYSTEM } from "./travel";
import type { EvidenceSpec, QuerySpec, SubsystemDef } from "./types";
import { VEHICLES_SUBSYSTEM } from "./vehicles";
import { IMPLEMENTED_SUBSYSTEMS } from "./vocabulary";

/**
 * Every built subsystem. Add one here once and every case can list it in its manifest. Subsystems
 * not built yet register only their vocabulary (planned.vocab.ts).
 */
export const SUBSYSTEMS: Readonly<Record<string, SubsystemDef>> = Object.fromEntries(
  [FIELD, INTERVIEWS, CANVASS_SUBSYSTEM, SOCIAL_SUBSYSTEM, MEDIA, TIPS_SUBSYSTEM, CCTV_SUBSYSTEM, VEHICLES_SUBSYSTEM, LICENSES_SUBSYSTEM, POLICE_SUBSYSTEM, PUBLIC_SUBSYSTEM, BUSINESS_RECORDS_SUBSYSTEM, ACCESS_LOGS_SUBSYSTEM, PHONE_SUBSYSTEM, LOCATION_SUBSYSTEM, FINANCIAL_SUBSYSTEM, TRAVEL_SUBSYSTEM, INSTITUTIONAL_SUBSYSTEM, PHYSICAL_SUBSYSTEM, SEARCH_OPS_SUBSYSTEM, ARREST_SUBSYSTEM].map((s) => [s.id, s]),
);

/** Fixed order for bake-time derived events. */
export const SUBSYSTEM_ORDER: readonly string[] = Object.keys(SUBSYSTEMS).sort();

for (const id of IMPLEMENTED_SUBSYSTEMS) if (!SUBSYSTEMS[id]) throw new Error(`Subsystem "${id}" is marked implemented but not registered`);

for (const s of Object.values(SUBSYSTEMS)) {
  if (!DESKS.some((d) => d.id === s.desk)) throw new Error(`Subsystem "${s.id}" names unknown desk "${s.desk}"`);
  for (const key of Object.keys({ ...s.personChecks, ...s.nameChecks, ...s.pairs })) {
    if (!s.resolvers[key]) throw new Error(`${s.id}: personChecks, nameChecks or pairs names resolver "${key}", which it doesn't have`);
  }
  for (const [subtype, spec] of Object.entries(s.evidence)) {
    for (const a of spec.about ?? []) {
      const cols = [a.subject, ...Object.values(a.fields).flatMap((f) => f.columns)].filter((c) => c !== "@time");
      const unknown = cols.find((c) => !spec.columns.some((o) => o.key === c));
      if (unknown !== undefined) throw new Error(`${s.id}.${subtype}: about names column "${unknown}", which it doesn't have`);
    }
    for (const c of spec.columns) {
      if (c.qualifier !== undefined && !spec.columns.some((o) => o.key === c.qualifier)) {
        throw new Error(`${s.id}.${subtype}: column "${c.key}" names qualifier column "${c.qualifier}", which it doesn't have`);
      }
    }
  }
}

/** Resolver key → the resolver and the subsystem it belongs to. */
export const SUBSYSTEM_RESOLVERS: Readonly<Record<string, { resolver: Resolver; subsystem: string }>> = (() => {
  const out: Record<string, { resolver: Resolver; subsystem: string }> = {};
  for (const s of Object.values(SUBSYSTEMS)) {
    for (const [key, resolver] of Object.entries(s.resolvers)) {
      if (out[key]) throw new Error(`Resolver "${key}" is registered by ${out[key].subsystem} and ${s.id}`);
      out[key] = { resolver, subsystem: s.id };
    }
  }
  return out;
})();

export function subsystemDef(id: string): SubsystemDef | undefined {
  return SUBSYSTEMS[id];
}

/** Every kind of record a subsystem makes in a case: its own, and those the case declares. */
export function evidenceOf(vocabulary: CaseVocabulary, subsystem: string): Readonly<Record<string, EvidenceSpec>> {
  const s = SUBSYSTEMS[subsystem];
  return s ? { ...s.evidence, ...s.declaredEvidence?.(vocabulary) } : {};
}

export function evidenceSpec(vocabulary: CaseVocabulary, category: string, subtype: string): EvidenceSpec | undefined {
  const s = SUBSYSTEMS[category];
  return s?.evidence[subtype] ?? s?.declaredEvidence?.(vocabulary)[subtype];
}

export function querySpec(subsystem: string, key: string): QuerySpec | undefined {
  return SUBSYSTEMS[subsystem]?.queries?.[key];
}
