import { readCaseDir, readJsonFile } from "../compiler/read-case";
import { bakeCase, type BakedCase } from "../engine/bake/bake";
import { buildCase, parseStandardActions, parseWorldRules, type LoadedCase, type RawCaseFiles } from "../engine/load/case-package";
import type { ActionDef } from "../engine/model/action";
import type { LoadError } from "../engine/load/errors";
import type { WorldRules } from "../engine/model/world-rules";
import type { EvidenceView } from "../engine/model/evidence";
import type { EvtId, SubsystemId } from "../engine/model/ids";
import type { Command } from "../engine/runtime/commands";
import { makeRuntime, startGame, step, type GameOptions, type GameState, type Runtime } from "../engine/runtime/game";
import type { Resolver } from "../engine/runtime/resolvers";

export const TOY_CASE_DIR = "cases/case-000";
export const WORLD_RULES_PATH = "rules/world-rules.json";
export const STANDARD_ACTIONS_PATH = "rules/actions.json";

export function loadStandardActions(): ActionDef[] {
  const { file, error } = readJsonFile(STANDARD_ACTIONS_PATH, STANDARD_ACTIONS_PATH);
  if (error) throw new Error(error.message);
  const { actions, errors } = parseStandardActions(file!);
  if (!actions) throw new Error(JSON.stringify(errors));
  return actions;
}

export function loadWorldRules(): WorldRules {
  const { file, error } = readJsonFile(WORLD_RULES_PATH, WORLD_RULES_PATH);
  if (error) throw new Error(error.message);
  const { rules, errors } = parseWorldRules(file!);
  if (!rules) throw new Error(JSON.stringify(errors));
  return rules;
}

/** A fresh deep copy of the toy case's raw files, safe to mutate in a test. */
export function toyRaw(): RawCaseFiles {
  const { raw, errors } = readCaseDir(TOY_CASE_DIR);
  if (!raw || errors.length) throw new Error(JSON.stringify(errors));
  return JSON.parse(JSON.stringify(raw)) as RawCaseFiles;
}

/** The `data` of one raw file, typed loosely for mutation in tests. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function fileData(raw: RawCaseFiles, path: string): any {
  if (path === "manifest.json") return raw.manifest.data;
  const f = raw.files.find((x) => x.path === path);
  if (!f) throw new Error(`No file ${path}`);
  return f.data;
}

/** Loads raw case files, throwing on any load error. */
export function loadRaw(raw: RawCaseFiles, rules: WorldRules = loadWorldRules(), campaign?: unknown): LoadedCase {
  const r = buildCase(raw, rules, campaign, loadStandardActions());
  if (!r.ok) throw new Error(formatErrors(r.errors));
  return r.case;
}

/** Loads and bakes, throwing on any error. */
export function bakeRaw(raw: RawCaseFiles = toyRaw(), opts: { seed?: string; rules?: WorldRules } = {}): BakedCase {
  const r = bakeCase(loadRaw(raw, opts.rules), opts.seed === undefined ? {} : { seed: opts.seed });
  if (!r.ok) throw new Error(formatErrors(r.errors));
  return r.baked;
}

export function formatErrors(errors: readonly LoadError[]): string {
  return errors.map((e) => `${e.file}: ${e.path}: ${e.message}`).join("\n");
}

/** A deep copy of world rules, safe to mutate. */
export function rulesCopy(): WorldRules {
  return JSON.parse(JSON.stringify(loadWorldRules())) as WorldRules;
}

// ---------- Runtime helpers (milestone 3) ----------


/**
 * Test stand-in for the CCTV resolver (the real one is milestone 4): one observation per
 * vehicle_pass at a place the camera covers, inside the requested window and the retention bound.
 */
export const fakeCctv: Resolver = (input, world) => {
  const cam = input.target;
  if (!cam || !input.window) return { evidence: [], reveals: [] };
  const covered = new Set(cam.links.filter((l) => l.rel === "covers").map((l) => l.to as string));
  const from = Math.max(input.window.from, input.retainedFrom ?? -Infinity);
  const evidence = world
    .events()
    .filter((e) => e.type === "vehicle_pass" && e.location && covered.has(e.location) && e.t >= from && e.t <= input.window!.to)
    .map((e) => ({
      view: {
        category: "cctv" as SubsystemId,
        subtype: "vehicle_observation",
        source: cam.id,
        eventTime: e.t,
        characters: [],
        locations: [e.location!],
        data: { vehicle: e.payload["vehicle"] ?? null },
        reliability: 0.95,
      } satisfies Omit<EvidenceView, "id" | "acquiredAt">,
      derivedFrom: [e.id as EvtId],
      relevance: e.tags.includes("core") ? ("direct" as const) : ("background" as const),
    }));
  return { evidence, reveals: [] };
};

/** The toy case, baked, as a runtime (with the stand-in CCTV resolver unless `resolvers` says otherwise). */
export function toyRuntime(raw: RawCaseFiles = toyRaw(), resolvers: Readonly<Record<string, Resolver>> = { cctv_pull: fakeCctv }, campaign?: unknown): Runtime {
  const r = bakeCase(loadRaw(raw, loadWorldRules(), campaign));
  if (!r.ok) throw new Error(formatErrors(r.errors));
  return makeRuntime(r.baked, resolvers);
}

/** Runs commands in order, throwing on the first rejected one. */
export function run(rt: Runtime, commands: readonly Command[], opts: GameOptions = {}, from?: GameState): GameState {
  let state = from ?? startGame(rt, opts);
  for (const c of commands) {
    const r = step(rt, state, c);
    if (!r.ok) throw new Error(`${JSON.stringify(c)}: ${r.errors.join("; ")}`);
    state = r.state;
  }
  return state;
}

export function readScript(name: string): Command[] {
  const { file, error } = readJsonFile(`tests/fixtures/scripts/${name}.json`, name);
  if (error) throw new Error(error.message);
  return (file!.data as { commands: Command[] }).commands;
}

export const V = (target: string): Command => ({ type: "act", action: "campaign:act.visit" as never, target: target as never, citations: [] });
export const I = (target: string): Command => ({ type: "act", action: "campaign:act.interview" as never, target: target as never, citations: [] });
export const APPEAL: Command = { type: "act", action: "campaign:act.media_appeal" as never, citations: [] };
export const WAIT = (minutes: number): Command => ({ type: "wait", minutes });
