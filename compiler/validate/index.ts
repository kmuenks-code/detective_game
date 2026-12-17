import type { BakedCase } from "../../engine/bake/bake";
import { checkAccounts } from "./accounts";
import { checkCustody } from "./custody";
import { checkDeaths } from "./deaths";
import { checkDebrief } from "./debrief";
import { checkGenerated } from "./generated";
import { checkKnowledge } from "./knowledge";
import { checkNoise } from "./noise";
import { checkPhones } from "./phones";
import { checkPhysical } from "./physical";
import { checkSocial } from "./social";
import { checkTravel } from "./travel";
import type { Finding, Validator } from "./types";
import { baselineRun, validateRun } from "./run";

export type { Finding } from "./types";

/**
 * World-consistency validators (DESIGN §10) that run on a baked case. Provenance, red-herring
 * fairness, solvability and the admissible path need evidence and actions: later milestones.
 */
export const VALIDATORS: readonly (readonly [string, Validator])[] = [
  ["physical", checkPhysical],
  ["knowledge", checkKnowledge],
  ["phones", checkPhones],
  ["deaths", checkDeaths],
  ["accounts", checkAccounts],
  ["social", checkSocial],
  ["custody", checkCustody],
  ["noise", checkNoise],
  ["generated", checkGenerated],
  ["travel", checkTravel],
  ["debrief", checkDebrief],
];

export function validateBaked(b: BakedCase): Finding[] {
  return VALIDATORS.flatMap(([, v]) => v(b));
}

/**
 * What `case:check` runs: the world validators on the baked log, except physical, knowledge, phones, deaths,
 * accounts and social, which run on the baseline run's log (baked + what the world appends by itself; see run.ts).
 */
export function validateCase(b: BakedCase): Finding[] {
  let state;
  try {
    state = baselineRun(b);
  } catch (e) {
    return [{ severity: "error", check: "run", file: "behaviors/", path: "", message: (e as Error).message }];
  }
  return [
    ...VALIDATORS.filter(([name]) => !["physical", "knowledge", "phones", "deaths", "accounts", "social"].includes(name)).flatMap(([, v]) => v(b)),
    ...validateRun(b, state),
  ];
}
