import { z } from "zod";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import type { EntityId, EvtId, LocId, SubsystemId } from "../model/ids";
import type { EvidenceDraft, Resolver } from "../runtime/resolvers";
import { ACCESS, ACCESS_LOG, ACCESS_LOGS, ACCESS_LOGS_VOCABULARY, SYSTEMS } from "./access-logs.vocab";
import { GAP_SPEC, cmpStr, coveredLocations, gapDrafts, inOutage, outagesOf, partiesIn, relevanceOf, requestProblems, retainedWindow } from "./common";
import type { SubsystemDef } from "./types";

/**
 * Access logs (DESIGN §6.2): alarms armed and disarmed, badges, logins. A log says whose code,
 * badge or account was used, as a name; it can't say who was holding it. Outages leave gap records.
 */

export const AccessEntry = z.strictObject({ system: z.string(), action: z.string(), user: z.string().nullable() });

const systemsOf = (source: Entity | Character) => new Set(Array.isArray(source.attrs[SYSTEMS]) ? (source.attrs[SYSTEMS] as string[]) : []);

const logs = (source: Entity | Character, e: WorldEvent) =>
  e.type === ACCESS && e.location !== undefined && coveredLocations(source).has(e.location) && systemsOf(source).has(String(e.payload["system"]));

const accessLog: Resolver = (input, world) => {
  const source = input.target;
  if (!source || !input.window) return { evidence: [], reveals: [] };
  const kept = retainedWindow(source, input.window, input.retainedFrom);
  const notes = kept.note ? [kept.note] : [];
  if (kept.from > kept.to) return { evidence: [], reveals: [], notes };
  const reliability = world.baked.worldRules.reliability[ACCESS_LOG] ?? 0.98;
  const events = world.events().filter((e) => e.t <= input.requestedAt);
  const outages = outagesOf(events, source.id, kept.from, kept.to);
  const evidence: EvidenceDraft[] = gapDrafts(ACCESS_LOGS, source, outages, kept.from, kept.to, reliability);
  for (const e of events) {
    if (e.t < kept.from || e.t > kept.to || !logs(source, e) || inOutage(outages, e.t)) continue;
    const { name, people } = partiesIn(world);
    const user = name(e.payload["user"] ?? e.actors.find((a) => world.entity(a)?.kind === "character"));
    evidence.push({
      view: {
        category: ACCESS_LOGS as SubsystemId,
        subtype: "entry",
        source: source.id as EntityId,
        eventTime: e.t,
        characters: [],
        locations: [e.location as LocId],
        data: { system: e.payload["system"]!, action: e.payload["action"]!, user },
        reliability,
      },
      derivedFrom: [e.id as EvtId],
      relevance: relevanceOf([e]),
      identifies: people() as EntityId[],
    });
  }
  evidence.sort((a, b) => a.view.eventTime! - b.view.eventTime! || cmpStr(a.derivedFrom[0]!, b.derivedFrom[0]!));
  if (evidence.length === 0 && notes.length === 0) notes.push({ code: "no_records" });
  return { evidence, reveals: [], notes };
};

export const ACCESS_LOGS_SUBSYSTEM: SubsystemDef = {
  id: ACCESS_LOGS,
  label: "Access logs",
  desk: "business",
  vocabulary: ACCESS_LOGS_VOCABULARY,
  resolvers: { access_log: accessLog },
  evidence: {
    entry: {
      label: "Access log entry",
      data: AccessEntry,
      columns: [
        { key: "system", label: "System", format: "enum" },
        { key: "action", label: "Action", format: "enum" },
        { key: "user", label: "User", format: "name" },
      ],
    },
    gap: GAP_SPEC,
  },
  checkEntity(e, _rules, err) {
    if (e.kind !== "source" || e.attrs["sourceType"] !== ACCESS_LOG) return;
    if (systemsOf(e).size === 0) err(["attrs"], `An access_log source needs attrs.${SYSTEMS}: the systems it logs (alarm, badge, register...)`);
    if (coveredLocations(e).size === 0) err(["links"], `An access_log source needs at least one "covers" link to a place`);
  },
  checkProvenance(i) {
    const source = i.baked.entities.get(i.view.source);
    if (!source) return [`source ${i.view.source} doesn't exist`];
    if (i.view.subtype === "gap") {
      return i.events.filter((e) => e.type !== "source_outage" || !e.actors.includes(source.id as EntityId)).map((e) => `gap derives from ${e.id}, which is not an outage of ${source.id}`);
    }
    return [...i.events.filter((e) => !logs(source, e)).map((e) => `${e.id} (${e.type}) is not something ${source.id} logs`), ...requestProblems(i, source)];
  },
};
