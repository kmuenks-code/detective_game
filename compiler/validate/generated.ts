import type { BakedCase } from "../../engine/bake/bake";
import { isGeneratedId, parseId } from "../../engine/model/ids";
import { findingAt, type Finding } from "./types";

/**
 * Sanity checks on generated data: identifying attributes (plates) are unique across every
 * vehicle, generated ids use the reserved prefix, and events fall inside their generator's window.
 */
export function checkGenerated(b: BakedCase): Finding[] {
  const findings: Finding[] = [];

  const plates = new Map<string, string>();
  for (const ent of b.entities.values()) {
    if (parseId(ent.id)?.kind !== "veh") continue;
    const plate = ent.attrs["plate"];
    if (typeof plate !== "string") continue;
    const prev = plates.get(plate);
    if (prev) findings.push(findingAt(b, "generated", ent.id, `Plate "${plate}" is already used by ${prev}`, { subpath: "attrs.plate" }));
    else plates.set(plate, ent.id);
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
  return findings;
}
