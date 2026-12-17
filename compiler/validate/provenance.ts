import type { BakedCase } from "../../engine/bake/bake";
import type { GameState } from "../../engine/runtime/game";
import type { WorldEvent } from "../../engine/model/event";
import type { EvidenceHidden } from "../../engine/model/evidence";
import type { PlayerEvidenceEntry } from "../../engine/model/state";
import { cmpStr, sourceRetention } from "../../engine/subsystems/common";
import { subsystemDef } from "../../engine/subsystems/registry";
import { findingAt, type Finding } from "./types";

const CHECK = "provenance";

/**
 * Evidence provenance in a run (DESIGN §2.1: everything derives from the world event log). For
 * every evidence item the player holds:
 *   - it derives from at least one event, and each exists (baked, or appended during the run)
 *   - no derived event happened after the request that produced it (records can't hold the future)
 *   - the request it names is in the action log (or is the interview going on now, logged when it ends)
 *   - its subsystem's own check passes (the event was at a place the source covers, inside the
 *     requested window and not yet overwritten, and is something the source records)
 * `b` is the baked case with the run's appended events merged in (`withRunEvents`).
 * A failure is an engine bug, not a case-data error; findings point at the derived event's origin.
 */
export function checkProvenance(b: BakedCase, state: GameState): Finding[] {
  const byId = new Map<string, WorldEvent>(b.events.map((e) => [e.id, e]));
  const out: Finding[] = [];
  const provenance: Readonly<Record<string, EvidenceHidden>> = state.world.evidenceProvenance;
  const held: Readonly<Record<string, PlayerEvidenceEntry>> = state.player.evidence;
  for (const evId of Object.keys(provenance).sort(cmpStr)) {
    const hidden = provenance[evId]!;
    const anchor = hidden.derivedFrom[0] ?? "";
    const fail = (message: string) => out.push(findingAt(b, CHECK, anchor, `evidence ${evId}: ${message}`));
    const view = held[evId]?.item;
    if (!view) {
      fail("has provenance but the player doesn't hold it");
      continue;
    }
    if (hidden.derivedFrom.length === 0) {
      fail("derives from no world event");
      continue;
    }
    const missing = hidden.derivedFrom.filter((id) => !byId.has(id));
    if (missing.length) {
      fail(`derives from events that don't exist: ${missing.join(", ")}`);
      continue;
    }
    const events = hidden.derivedFrom.map((id) => byId.get(id)!);
    const request = hidden.requestSeq === undefined ? undefined : state.player.log[hidden.requestSeq];
    const ongoing = state.player.interviews.some((i) => i.seq === hidden.requestSeq && i.endedAt === undefined);
    if (hidden.requestSeq !== undefined && !request && !ongoing) fail(`names request #${hidden.requestSeq}, which isn't in the action log`);
    if (request) {
      // What the request itself had done (a search, a lab test) is logged when it is done.
      const own = `${b.manifest.id}:evt.gen.action.${hidden.requestSeq}_`;
      for (const e of events) if (e.t > (e.id.startsWith(own) ? view.acquiredAt : request.at)) fail(`derives from ${e.id} at ${e.t}, after the request at ${request.at}`);
    }
    // A record may support fewer facts than its events established, never others.
    for (const f of hidden.supports ?? []) {
      if (!events.some((e) => e.facts.includes(f) || e.conveys.includes(f))) fail(`supports "${f}", which none of its events established or conveyed`);
    }
    const def = subsystemDef(view.category);
    if (!def) {
      fail(`its category "${view.category}" is not a subsystem`);
      continue;
    }
    const problems =
      def.checkProvenance?.({ view, hidden, events, request, baked: b, retentionOf: (e) => sourceRetention(b.worldRules.retention, e) }) ?? [];
    for (const p of problems) fail(p);
  }
  return out;
}
