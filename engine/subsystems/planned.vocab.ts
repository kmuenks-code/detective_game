import type { Vocabulary } from "./vocab-types";

/**
 * Names for subsystems that are not built yet. Registering them keeps every name checked: a case may
 * use them, and `case:check` lists them as "awaiting subsystem". When a subsystem is built, its
 * vocabulary moves into its SubsystemDef. Every Tier 1 subsystem is built (milestone 8f); what is
 * left is for later cases (DESIGN §6.2, Tier 2).
 */
export const PLANNED_VOCABULARIES: readonly Vocabulary[] = [{ owner: "device_forensics", eventTypes: {} }];
