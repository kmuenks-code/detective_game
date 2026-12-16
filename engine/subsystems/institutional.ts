import { z } from "zod";
import type { EntityId, EvtId, CharId, SubsystemId } from "../model/ids";
import { GameTime } from "../model/time";
import type { EvidenceDraft, Resolver } from "../runtime/resolvers";
import { cmpStr, relevanceOf } from "./common";
import { INSTITUTION, INSTITUTION_RECORDS, INSTITUTION_STAY, INSTITUTIONAL, INSTITUTIONAL_VOCABULARY, INSTITUTIONS } from "./institutional.vocab";
import type { SubsystemDef } from "./types";

/**
 * Institutional checks (DESIGN §6.2): calling round the hospitals, jails, shelters and the morgue to
 * ask whether they have someone. One check asks them all. Usually nobody does, which is what makes
 * it a quick and realistic first step. The answer says where and since when, never why.
 */

export const Stay = z.strictObject({ person: z.string(), institution: z.enum(INSTITUTIONS), until: GameTime.nullable(), status: z.string().nullable() });

const check: Resolver = (input, world) => {
  const who = input.target;
  if (!who) return { evidence: [], reveals: [] };
  const evidence = world
    .events()
    .filter((e) => e.type === INSTITUTION_STAY && e.t <= input.requestedAt && e.actors.includes(who.id as EntityId))
    .sort((a, b) => a.t - b.t || cmpStr(a.id, b.id))
    .map((e): EvidenceDraft => {
      const source = world.entity(String(e.payload["institution"]))!;
      return {
        view: {
          category: INSTITUTIONAL as SubsystemId,
          subtype: "stay",
          source: source.id as EntityId,
          eventTime: e.t,
          characters: [who.id as CharId],
          locations: [],
          // Someone still there when the player asks is still there, whatever the log has in store.
          data: { person: who.id, institution: source.attrs[INSTITUTION]!, until: e.tEnd !== undefined && e.tEnd <= input.requestedAt ? e.tEnd : null, status: e.payload["status"] ?? null },
          reliability: world.baked.worldRules.reliability[INSTITUTIONAL] ?? 0.95,
        },
        derivedFrom: [e.id as EvtId],
        relevance: relevanceOf([e]),
        identifies: [who.id as EntityId],
      };
    });
  return { evidence, reveals: evidence.map((d) => d.view.source), notes: evidence.length ? [] : [{ code: "no_records" }] };
};

export const INSTITUTIONAL_SUBSYSTEM: SubsystemDef = {
  id: INSTITUTIONAL,
  label: "Hospitals, jails, shelters and morgues",
  desk: "records",
  vocabulary: INSTITUTIONAL_VOCABULARY,
  resolvers: { institution_check: check },
  evidence: {
    stay: {
      label: "Institution has someone",
      data: Stay,
      columns: [
        { key: "person", label: "Person", format: "entity" },
        { key: "institution", label: "Institution", format: "enum" },
        { key: "until", label: "Left", format: "time" },
        { key: "status", label: "Status", format: "text" },
      ],
      about: [{ subject: "person", fields: { institutions: { columns: ["institution", "@time", "until", "status"] } } }],
    },
  },
  personChecks: { institution_check: ["institutions"] },
  checkEntity(e, _rules, err) {
    if (e.kind === "source" && e.attrs["sourceType"] === INSTITUTION_RECORDS && e.attrs[INSTITUTION] === undefined) {
      err(["attrs"], `An ${INSTITUTION_RECORDS} source needs attrs.${INSTITUTION}: ${INSTITUTIONS.join(", ")}`);
    }
  },
  checkCase(entities, _rules, err) {
    // The check says nobody has the person: that only means something if there is someone to ask.
    if (!entities.some((e) => e.kind === "source" && e.attrs["sourceType"] === INSTITUTION_RECORDS)) {
      err("", ["subsystems"], `The case needs at least one institution to ask: add a source with "sourceType": "${INSTITUTION_RECORDS}" (in the case or its setting)`);
    }
  },
  checkProvenance(i) {
    const source = i.baked.entities.get(i.view.source);
    const out = source?.attrs["sourceType"] === INSTITUTION_RECORDS ? [] : [`${i.view.source} is not an institution`];
    for (const e of i.events) {
      if (e.type !== INSTITUTION_STAY || e.payload["institution"] !== i.view.source) out.push(`${e.id} is not a stay at ${i.view.source}`);
      if (i.request && !e.actors.includes(i.request.target as EntityId)) out.push(`${e.id} is about someone else than ${i.request.target}`);
    }
    return out;
  },
};
