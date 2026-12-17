import { z } from "zod";
import type { Character } from "../model/character";
import type { CharId, EntityId, SubsystemId } from "../model/ids";
import { actionEventId, type Resolver } from "../runtime/resolvers";
import { ARREST, ARREST_VOCABULARY, ARRESTED } from "./arrest.vocab";
import { sourceOfType } from "./common";
import { INSTITUTION, INSTITUTION_RECORDS, INSTITUTION_STAY } from "./institutional.vocab";
import { POLICE_RECORDS } from "./police.vocab";
import type { SubsystemDef } from "./types";

/**
 * Arrests (DESIGN §6.3). A court issues the warrant on records that show something the person did
 * (engine/runtime/legal.ts); then they have to be found. What being in custody changes is in
 * engine/runtime/custody.ts. The record names the charges the cited records bear out, and no others.
 */

const Arrest = z.strictObject({ person: z.string(), charges: z.string() });

const arrest: Resolver = (input, world) => {
  const who = input.target as Character | undefined;
  const source = sourceOfType(world.baked.entities.values(), POLICE_RECORDS);
  if (!who || !source) return { evidence: [], reveals: [] };
  if (input.reachable(who.id) !== "yes") return { evidence: [], reveals: [], notes: [{ code: "not_located" }] };
  const shown = new Set<string>(input.cited().flatMap((c) => c.supports));
  const charges = (who.charges ?? []).filter((c) => c.facts.some((f) => shown.has(f))).map((c) => c.charge);
  const jail = [...world.baked.entities.values()].find((e) => e.kind === "source" && e.attrs["sourceType"] === INSTITUTION_RECORDS && e.attrs[INSTITUTION] === "jail");
  return {
    evidence: [
      {
        view: {
          category: ARREST as SubsystemId,
          subtype: "arrest",
          source: source.id as EntityId,
          eventTime: input.now,
          characters: [who.id],
          locations: [],
          data: { person: who.id, charges: charges.join("; ") },
          reliability: world.baked.worldRules.reliability[POLICE_RECORDS] ?? 0.95,
        },
        derivedFrom: [actionEventId(world, input.seq)],
        relevance: "background",
        identifies: [who.id as EntityId],
        supports: [],
      },
    ],
    reveals: [source.id as EntityId],
    happens: [
      { type: ARRESTED, actors: [who.id as EntityId], payload: { charges } },
      ...(jail ? [{ type: INSTITUTION_STAY, actors: [who.id as EntityId], payload: { institution: jail.id, status: "Booked, awaiting a hearing" } }] : []),
    ],
    arrests: who.id as CharId,
    notes: [{ code: "arrested" }],
  };
};

export const ARREST_SUBSYSTEM: SubsystemDef = {
  id: ARREST,
  label: "Arrests",
  desk: "people",
  vocabulary: ARREST_VOCABULARY,
  resolvers: { arrest },
  evidence: {
    arrest: {
      label: "Arrest",
      reference: true,
      data: Arrest,
      columns: [
        { key: "person", label: "Person", format: "entity" },
        { key: "charges", label: "Charges", format: "text" },
      ],
    },
  },
  checkCase(entities, _rules, err) {
    if (!sourceOfType(entities, POLICE_RECORDS)) err("", ["subsystems"], `Arrests are police records: add a source with "sourceType": "${POLICE_RECORDS}" (in the case or its setting)`);
  },
  checkProvenance(i) {
    return i.events.some((e) => e.type === ARRESTED && e.actors.includes(i.view.data["person"] as EntityId)) ? [] : [`derives from no arrest of ${String(i.view.data["person"])}`];
  },
};
