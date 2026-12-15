import { z } from "zod";
import type { Character } from "../model/character";
import type { WorldEvent } from "../model/event";
import type { CharId, EntityId, EvtId, SubsystemId } from "../model/ids";
import { parseId } from "../model/ids";
import { BUILDS } from "../model/person";
import type { Resolver } from "../runtime/resolvers";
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

/** Looks up the target's license. The record has no time: it says how things stand, not when. */
const licenseLookup: Resolver = (input, world) => {
  const who = input.target;
  const registry = sourceOfType(world.baked.entities.values(), LICENSE_REGISTRY);
  const issued = world
    .events()
    .filter((e) => e.type === LICENSE_ISSUED && e.t <= input.requestedAt && e.actors[0] === who?.id)
    .at(-1);
  if (!who || who.kind !== "character" || !registry || !issued) return { evidence: [], reveals: [], notes: [{ code: "no_records" }] };
  const ch = who as Character;
  return {
    evidence: [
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
        derivedFrom: [issued.id as EvtId],
        relevance: relevanceOf([issued]),
        identifies: [ch.id as EntityId],
      },
    ],
    reveals: [registry.id as EntityId],
  };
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
    events.push({ id, t: ctx.rules.licenses.issuedAt, type: LICENSE_ISSUED, actors: [ch.id as EntityId], payload: {}, tags: ["background"], facts: [], conveys: [] });
    origin.set(id, ch.id);
  }
  return { events, origin };
}

export const LICENSES_SUBSYSTEM: SubsystemDef = {
  id: DRIVER_LICENSES,
  label: "Driver's licenses",
  desk: "vehicles",
  vocabulary: LICENSES_VOCABULARY,
  resolvers: { license_lookup: licenseLookup },
  evidence: {
    license: {
      label: "Driver's license",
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
