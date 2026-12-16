import type { BakedCase } from "../../engine/bake/bake";
import { effectiveNoise } from "../../engine/model/world-rules";
import { TIP_CALL } from "../../engine/subsystems/tips.vocab";
import type { Finding } from "./types";

/**
 * Noise budget, the counting part of DESIGN §10's contradiction budget: the number of deliberate
 * lies, witness inaccuracies, red herrings and false tips stays within the case's noise settings (manifest
 * values over world-rule defaults). Evidence-level contradiction checks need evidence (M4+).
 */
export function checkNoise(b: BakedCase): Finding[] {
  const noise = effectiveNoise(b.worldRules.noise, b.manifest.noise);
  const lies: string[] = [];
  const distorted: string[] = [];
  for (const ch of b.characters.values()) {
    for (const k of ch.knowledge) {
      if (k.disclosure.lieWith) lies.push(`${ch.id} → ${k.disclosure.lieWith}`);
      if (k.belief === "distorted") distorted.push(`${ch.id} on ${k.factId}`);
    }
  }
  const herrings = [...b.characters.values()].filter((c) => c.caseRole === "red_herring").map((c) => c.id);

  // Tips the case writes: in the truth, or sent by a rule or a scheduled change.
  const sent = [...b.behaviorRules, ...b.schedule].flatMap((r) => r.effects.flatMap((e) => (e.type === "appendEvents" ? e.events : [])));
  const falseTips = [...b.events, ...sent].filter((e) => e.type === TIP_CALL && e.conveys.some((f) => b.facts.get(f)?.truth === false)).map((e) => e.id);

  const findings: Finding[] = [];
  const cap = (key: "deliberateLies" | "witnessInaccuracies" | "redHerrings" | "maliciousTips", what: string, found: string[]) => {
    const max = noise[key];
    if (max === undefined || found.length <= max) return;
    findings.push({
      severity: "error",
      check: "noise",
      file: b.manifest.noise[key] !== undefined ? "manifest.json" : "rules/world-rules.json",
      path: `noise.${key}`,
      message: `${found.length} ${what} but the budget is ${max}: ${found.join("; ")}`,
    });
  };
  cap("deliberateLies", "deliberate lies (knowledge with lieWith)", lies);
  cap("witnessInaccuracies", "witness inaccuracies (distorted beliefs)", distorted);
  cap("redHerrings", "red herrings (characters with caseRole red_herring)", herrings);
  cap("maliciousTips", "false tips (calls that claim a false fact)", falseTips);
  return findings;
}
