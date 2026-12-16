import type { Vocabulary } from "./vocab-types";

/**
 * Names for Tier 1 subsystems that are not built yet (milestone 8). Registering them now keeps
 * every name checked: a case may use them, and `case:check` lists them as "awaiting subsystem".
 * When a subsystem is built, its vocabulary moves into its SubsystemDef.
 */
export const PLANNED_VOCABULARIES: readonly Vocabulary[] = [
  { owner: "search_ops", eventTypes: {} },
  { owner: "physical", eventTypes: {} },
];
