import type { BakedCase } from "../../engine/bake/bake";
import { Town, plateKey } from "../../engine/bake/town";
import { isGeneratedId, parseId } from "../../engine/model/ids";
import { isRecorded } from "../../engine/subsystems/business-records";
import { VEHICLE_ATTR } from "../../engine/subsystems/vehicles.vocab";
import { findingAt, type Finding } from "./types";

/**
 * Sanity checks on generated data: plates are unique within their issuing state across every
 * vehicle, generated ids use the reserved prefix, and events fall inside their generator's window.
 */
export function checkGenerated(b: BakedCase): Finding[] {
  const findings: Finding[] = [];

  const plates = new Map<string, string>();
  for (const ent of b.entities.values()) {
    if (parseId(ent.id)?.kind !== "veh") continue;
    const plate = ent.attrs[VEHICLE_ATTR.plate];
    if (typeof plate !== "string") continue;
    const state = ent.attrs[VEHICLE_ATTR.plateState];
    const key = plateKey(typeof state === "string" ? state : "", plate);
    const prev = plates.get(key);
    if (prev) findings.push(findingAt(b, "generated", ent.id, `Plate "${plate}"${typeof state === "string" ? ` (${state})` : ""} is already used by ${prev}`, { subpath: "attrs.plate" }));
    else plates.set(key, ent.id);
  }

  for (const ent of b.generatedEntities) {
    if (!isGeneratedId(ent.id)) findings.push(findingAt(b, "generated", ent.id, `Generated entity "${ent.id}" doesn't use the reserved "gen." prefix`));
  }

  const windows = new Map<string, { from: number; to: number }>(b.generators.map((g) => [g.id, g.window]));
  for (const e of b.events) {
    if (!isGeneratedId(e.id)) continue;
    const genId = b.generatedBy.get(e.id);
    const w = genId ? windows.get(genId) : undefined;
    if (w && (e.t < w.from || e.t >= w.to)) {
      findings.push(findingAt(b, "generated", e.id, `Generated event ${e.id} at ${e.t} is outside its generator's window [${w.from}, ${w.to})`));
    }
  }

  // Authored plates and numbers win over the town's, but then a resident differs in this one case.
  for (const c of new Town(b, b.bake.seed).clashes()) {
    findings.push(
      findingAt(b, "generated", c.authored, `${c.authored} has ${c.attr} ${c.value}, which ${c.resident} has in every other case set here: choose another (phone numbers: the reserved range in world rules background.phones)`, { severity: "warning" }),
    );
  }

  // A log no source keeps would be work for nothing, and an empty pull the author doesn't expect.
  for (const g of b.generators) {
    if (g.type !== "record_log" || b.vocabulary.recordKinds.get(g.kind)?.keptBy === "public") continue;
    const made = b.events.find((e) => b.generatedBy.get(e.id) === g.id);
    if (made && !isRecorded(b.vocabulary, b.entities.values(), made)) {
      findings.push(findingAt(b, "generated", g.id, `No source keeps "${g.kind}" records at ${g.location}: add the kind to the \`keeps\` of a business_records source that covers it`, { severity: "warning" }));
    }
  }
  return findings;
}
