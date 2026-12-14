import type { BakedCase } from "../../engine/bake/bake";
import type { Origin } from "../../engine/load/case-package";
import type { GameState } from "../../engine/runtime/game";
import { checkKnowledge } from "./knowledge";
import { checkPhysical } from "./physical";
import type { Finding } from "./types";

const byTimeThenId = (a: { t: number; id: string }, b: { t: number; id: string }) => a.t - b.t || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Reactive events are validated like baked ones (DESIGN §4): reruns the physical and knowledge
 * checks on the baked log plus everything rules and scheduled changes appended during a run.
 * Repeat instances (`<template>.n<k>`) are reported where their template was authored.
 */
export function validateRun(b: BakedCase, state: GameState): Finding[] {
  const appended = state.world.appendedEvents;
  const origins = new Map<string, Origin>(b.origins);
  for (const e of appended) {
    if (origins.has(e.id)) continue;
    const m = /^(.*)\.n\d+$/.exec(e.id);
    const o = m ? b.origins.get(m[1]!) : undefined;
    if (o) origins.set(e.id, o);
  }
  const merged: BakedCase = { ...b, origins, events: [...b.events, ...appended].sort(byTimeThenId) };
  return [...checkPhysical(merged), ...checkKnowledge(merged)];
}
