import { CANVASS, CANVASS_VOCABULARY, DOORS } from "./canvass.vocab";
import { INTERVIEWS_ID } from "./interviews";
import type { SubsystemDef } from "./types";

/**
 * Canvassing (DESIGN §6.2): asking everyone at a place whether they saw something. The simulation
 * does the asking (engine/runtime/canvass.ts). What people say are `statement` records like those of
 * an interview, so this subsystem has no evidence of its own.
 */

/** The resolver key of actions that canvass a place. */
export const CANVASS_RESOLVER = "canvass";

export const CANVASS_SUBSYSTEM: SubsystemDef = {
  id: CANVASS,
  label: "Canvass",
  desk: "field",
  vocabulary: CANVASS_VOCABULARY,
  // The simulation asks people instead of calling this.
  resolvers: { [CANVASS_RESOLVER]: () => ({ evidence: [], reveals: [] }) },
  evidence: {},
  checkEntity(e, rules, err) {
    if (e.kind !== "location" || e.attrs[DOORS] === undefined) return;
    if (!rules.background.canvass) err(["attrs", DOORS], "Places with `doors` need world rules background.canvass (what neighbors say)");
    if (!rules.background.names) err(["attrs", DOORS], "Places with `doors` need world rules background.names (what neighbors are called)");
  },
  checkCase(_entities, rules, err) {
    if (!rules.interviews) err("", ["subsystems"], `"${CANVASS}" needs world rules interviews: people are asked one of its questions (list "${INTERVIEWS_ID}" too)`);
  },
};
