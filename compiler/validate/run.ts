import type { BakedCase } from "../../engine/bake/bake";
import type { Origin } from "../../engine/load/case-package";
import { makeRuntime, startGame, step, type GameState } from "../../engine/runtime/game";
import { checkAccounts } from "./accounts";
import { checkDeaths } from "./deaths";
import { checkKnowledge } from "./knowledge";
import { checkPhones } from "./phones";
import { checkPhysical } from "./physical";
import { checkProvenance } from "./provenance";
import { checkSocial } from "./social";
import type { Finding } from "./types";

const byTimeThenId = (a: { t: number; id: string }, b: { t: number; id: string }) => a.t - b.t || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Reactive events are validated like baked ones (DESIGN §4): reruns the physical, knowledge,
 * phone, death, account and post checks on the baked log plus everything rules and scheduled changes appended during a run.
 * Repeat instances (`<template>.n<k>`) are reported where their template was authored. Also
 * checks the provenance of every evidence item the player holds (`provenance.ts`).
 */
export function validateRun(b: BakedCase, state: GameState): Finding[] {
  const merged = withRunEvents(b, state);
  return [...checkPhysical(merged), ...checkKnowledge(merged), ...checkPhones(merged), ...checkDeaths(merged), ...checkAccounts(merged), ...checkSocial(merged), ...checkProvenance(merged, state)];
}

/** The baked case with a run's appended events merged into its log (origins mapped to their templates). */
export function withRunEvents(b: BakedCase, state: GameState): BakedCase {
  const appended = [...state.world.appendedEvents, ...state.world.ordinaryEvents];
  const origins = new Map<string, Origin>(b.origins);
  for (const e of appended) {
    if (origins.has(e.id)) continue;
    const m = /^(.*)\.[ns]\d+$/.exec(e.id);
    const o = m ? b.origins.get(m[1]!) : undefined;
    if (o) origins.set(e.id, o);
  }
  // What somebody missing was caught up in ended when they were found.
  const found = new Map<string, number>(state.player.found.map((f) => [f.who, f.at]));
  const baked = b.events.map((e) => {
    const until = Math.min(...e.actors.map((a) => found.get(a) ?? Infinity));
    return e.tEnd !== undefined && e.t <= until && e.tEnd > until ? { ...e, tEnd: until } : e;
  });
  return { ...b, origins, events: [...baked, ...appended].sort(byTimeThenId) };
}

/**
 * The baseline run: the case played with no player actions until it ends (the time limit or a
 * terminal outcome). It is what the world does by itself: scheduled changes and time-triggered
 * rules. `case:check` validates its log, so events that scheduled changes append after T0 (and
 * the knowledge they carry) are checked like baked ones.
 */
export function baselineRun(b: BakedCase): GameState {
  const rt = makeRuntime(b);
  const s = startGame(rt);
  const r = step(rt, s, { type: "wait", minutes: b.manifest.timeLimit });
  if (!r.ok) throw new Error(`Baseline run failed: ${r.errors.join("; ")}`);
  return r.state;
}
