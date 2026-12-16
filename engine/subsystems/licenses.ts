import { z } from "zod";
import type { Character } from "../model/character";
import type { WorldEvent } from "../model/event";
import type { CharId, EntityId, EvtId, SubsystemId } from "../model/ids";
import { parseId } from "../model/ids";
import { BUILDS } from "../model/person";
import type { EvidenceDraft, Resolver, ResolverInput, ResolverOutput, ResolverWorld } from "../runtime/resolvers";
import { checkOneSource, cmpStr, description, relevanceOf, sourceOfType } from "./common";
import { DRIVER_LICENSES, LICENSES_VOCABULARY, LICENSE_ISSUED, LICENSE_REGISTRY } from "./licenses.vocab";
import type { BakeEventsContext, SubsystemDef } from "./types";

/**
 * Driver's licenses (DESIGN §6.2): what the license registry says a person looks like and where
 * they live. Everyone old enough has one, derived at bake like vehicle registrations, so a lookup
 * works the same for a suspect and a stranger. The record shows the character's own description,
 * the same values cameras see, so licenses and footage always agree.
 */

export const License = z.strictObject({
  holder: z.string(),
  age: z.number().int(),
  heightCm: z.number().int().nullable(),
  weightKg: z.number().int().nullable(),
  build: z.enum(BUILDS).nullable(),
  address: z.string().nullable(),
});

/** The licenses of these people. A record has no time: it says how things stand, not when. */
function licensesOf(people: readonly Character[], input: ResolverInput, world: ResolverWorld): ResolverOutput {
  const registry = sourceOfType(world.baked.entities.values(), LICENSE_REGISTRY);
  const issued = new Map<string, WorldEvent>();
  for (const e of world.events()) if (e.type === LICENSE_ISSUED && e.t <= input.requestedAt) issued.set(e.actors[0]!, e);
  const evidence = people.flatMap((ch): EvidenceDraft[] => {
    const e = issued.get(ch.id);
    if (!registry || !e) return [];
    return [
      {
        view: {
          category: DRIVER_LICENSES as SubsystemId,
          subtype: "license",
          source: registry.id as EntityId,
          characters: [ch.id as CharId],
          locations: [],
          data: { holder: ch.id, ...description(ch) },
          reliability: world.baked.worldRules.reliability[DRIVER_LICENSES] ?? 0.98,
        },
        derivedFrom: [e.id as EvtId],
        relevance: relevanceOf([e]),
        identifies: [ch.id as EntityId],
      },
    ];
  });
  if (evidence.length === 0) return { evidence, reveals: [], notes: [{ code: "no_records" }] };
  return { evidence, reveals: [registry!.id, ...evidence.flatMap((d) => d.view.characters)] as EntityId[] };
}

const licenseLookup: Resolver = (input, world) =>
  licensesOf(input.target?.kind === "character" ? [input.target as Character] : [], input, world);

/** Letters and digits only, in lower case: `Dr. Ann O'Neil` → `dr ann oneil`. */
const nameWords = (s: string) => s.toLowerCase().replace(/['’]/g, "").split(/[^\p{L}\p{N}*]+/u).filter(Boolean);

const NameQuery = z.strictObject({
  name: z
    .string()
    .trim()
    .refine((s) => nameWords(s).some((w) => w.replace(/\*/g, "").length >= 2), "Give a name, or at least two letters of one"),
});

/**
 * Everyone licensed under a name: each word given is one of theirs (`*` ends a word early). People
 * share names, so this can bring up several; the records tell them apart.
 */
const licenseByName: Resolver = (input, world) => {
  const words = nameWords(NameQuery.parse(input.query ?? {}).name).map((w) => new RegExp(`^${w.replace(/\*/g, ".*")}$`, "u"));
  const found = [...world.baked.entities.values()]
    .filter((e): e is Character => e.kind === "character" && words.every((w) => nameWords((e as Character).name).some((n) => w.test(n))))
    .sort((a, b) => cmpStr(a.name, b.name) || cmpStr(a.id, b.id));
  const max = world.baked.worldRules.licenses.maxResults;
  if (found.length > max) return { evidence: [], reveals: [], notes: [{ code: "too_many_matches", count: found.length, limit: max }] };
  return licensesOf(found, input, world);
};

/** One license per character old enough, unless the case authored one for them. */
function bakeLicenses(ctx: BakeEventsContext): { events: WorldEvent[]; origin: Map<string, string> } {
  const authored = new Set(ctx.events.filter((e) => e.type === LICENSE_ISSUED).map((e) => e.actors[0] as string | undefined));
  const events: WorldEvent[] = [];
  const origin = new Map<string, string>();
  const people = [...ctx.entities.values()].filter((e): e is Character => e.kind === "character").sort((a, b) => cmpStr(a.id, b.id));
  for (const ch of people) {
    if (authored.has(ch.id) || ch.profile.age < ctx.rules.licenses.minAge) continue;
    const p = parseId(ch.id)!;
    const id = `${ctx.namespace}:evt.gen.license.${p.namespace.replace(/-/g, "_")}.${p.slug}` as EvtId;
    events.push({ id, t: ctx.town.timeFor(ch.id, ctx.rules.licenses.issuedAt), type: LICENSE_ISSUED, actors: [ch.id as EntityId], payload: {}, tags: ["background"], facts: [], conveys: [] });
    origin.set(id, ch.id);
  }
  return { events, origin };
}

export const LICENSES_SUBSYSTEM: SubsystemDef = {
  id: DRIVER_LICENSES,
  label: "Driver's licenses",
  desk: "vehicles",
  vocabulary: LICENSES_VOCABULARY,
  resolvers: { license_lookup: licenseLookup, license_by_name: licenseByName },
  queries: {
    person_name: {
      schema: NameQuery,
      fields: () => [{ name: "name", label: "Name", kind: "text", optional: false, hint: "Any part of the name; * = any run of letters (e.g. Al* Smith)" }],
    },
  },
  evidence: {
    license: {
      label: "Driver's license",
      reference: true,
      data: License,
      columns: [
        { key: "holder", label: "Holder", format: "entity" },
        { key: "age", label: "Age", format: "number" },
        { key: "heightCm", label: "Height", format: "height" },
        { key: "weightKg", label: "Weight", format: "weight" },
        { key: "build", label: "Build", format: "enum" },
        { key: "address", label: "Home address", format: "text" },
      ],
      about: [
        {
          subject: "holder",
          fields: {
            age: { columns: ["age"] },
            height: { columns: ["heightCm"] },
            weight: { columns: ["weightKg"] },
            build: { columns: ["build"] },
            address: { columns: ["address"] },
          },
        },
      ],
    },
  },
  personChecks: { license_lookup: ["age", "height", "weight", "build", "address"] },
  checkCase: (entities, _rules, err) => checkOneSource(entities, LICENSE_REGISTRY, "driver's license registry", err),
  checkProvenance(i) {
    const problems = i.events.every((e) => e.type === LICENSE_ISSUED && e.actors[0] === i.view.data["holder"])
      ? []
      : ["a license must derive from its holder's driver_license_issued event"];
    if (i.baked.entities.get(i.view.source)?.attrs["sourceType"] !== LICENSE_REGISTRY) problems.push(`a license's source must be the license registry, not ${i.view.source}`);
    return problems;
  },
  bakeEvents: bakeLicenses,
};
