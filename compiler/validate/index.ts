import type { BakedCase } from "../../engine/bake/bake";
import { checkGenerated } from "./generated";
import { checkKnowledge } from "./knowledge";
import { checkNoise } from "./noise";
import { checkPhysical } from "./physical";
import type { Finding, Validator } from "./types";

export type { Finding } from "./types";

/**
 * World-consistency validators (DESIGN §10) that run on a baked case. Provenance, red-herring
 * fairness, solvability and the admissible path need evidence and actions: later milestones.
 */
export const VALIDATORS: readonly (readonly [string, Validator])[] = [
  ["physical", checkPhysical],
  ["knowledge", checkKnowledge],
  ["noise", checkNoise],
  ["generated", checkGenerated],
];

export function validateBaked(b: BakedCase): Finding[] {
  return VALIDATORS.flatMap(([, v]) => v(b));
}
