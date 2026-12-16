import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { bakeCase, type BakedCase } from "../engine/bake/bake";
import { buildCase, parseSharedVocabulary, parseStandardActions, parseWorldRules, type LoadResult, type LoadedCase } from "../engine/load/case-package";
import type { ActionDef } from "../engine/model/action";
import type { VocabularyFile } from "../engine/model/vocabulary";
import type { WorldRules } from "../engine/model/world-rules";
import { formatError, type LoadError } from "../engine/load/errors";
import { isImplemented } from "../engine/subsystems/vocabulary";
import { readCaseDir, readJsonFile } from "./read-case";
import { validateCase, type Finding } from "./validate";
import { findCopresence, formatCopresence } from "./validate/copresence";
import { baselineRun, withRunEvents } from "./validate/run";

export const DEFAULT_WORLD_RULES = "rules/world-rules.json";

export interface CheckOptions {
  /** Also bake and validate this many other seeds (any seed should give a valid world). */
  seeds?: number;
  /** Write `<outDir>/<case-id>/baked.json`. */
  outDir?: string | undefined;
  /** Where setting packages live (default `settings/`). */
  settingsDir?: string | undefined;
  /** Also list characters placed together with no event between them (see validate/copresence.ts). */
  copresence?: boolean | undefined;
}

export interface CheckReport {
  ok: boolean;
  /** Load errors, bake errors and validator errors (findings with severity "error"). */
  errors: LoadError[];
  warnings: Finding[];
  loaded?: LoadedCase;
  baked?: BakedCase;
  /** Where the baked log was written, with `outDir`. */
  written?: string | undefined;
  /** Human-readable report, as printed by `npm run case:check`. */
  text: string;
}

export interface SharedRules {
  worldRules: WorldRules;
  /** Standard actions from `actions.json` next to the world rules file. */
  standardActions: ActionDef[];
  /** Names from `vocabulary.json` next to the world rules file, if there is one. */
  vocabulary?: VocabularyFile | undefined;
}

/** Reads the campaign rules folder: `world-rules.json` (the given path), with `actions.json` and `vocabulary.json` beside it. */
export function loadSharedRules(worldRulesPath = DEFAULT_WORLD_RULES): { rules?: SharedRules; errors: LoadError[] } {
  const rulesFile = readJsonFile(worldRulesPath, worldRulesPath);
  if (rulesFile.error) return { errors: [rulesFile.error] };
  const rules = parseWorldRules(rulesFile.file!);
  if (!rules.rules) return { errors: rules.errors };
  const actionsPath = join(dirname(worldRulesPath), "actions.json").split("\\").join("/");
  const actionsFile = readJsonFile(actionsPath, actionsPath);
  if (actionsFile.error) return { errors: [actionsFile.error] };
  const actions = parseStandardActions(actionsFile.file!);
  if (!actions.actions) return { errors: actions.errors };
  const namesPath = join(dirname(worldRulesPath), "vocabulary.json").split("\\").join("/");
  let vocabulary: VocabularyFile | undefined;
  if (existsSync(namesPath)) {
    const namesFile = readJsonFile(namesPath, namesPath);
    if (namesFile.error) return { errors: [namesFile.error] };
    const names = parseSharedVocabulary(namesFile.file!);
    if (!names.vocabulary) return { errors: names.errors };
    vocabulary = names.vocabulary;
  }
  return { rules: { worldRules: rules.rules, standardActions: actions.actions, vocabulary }, errors: [] };
}

/** Loads a case folder with the campaign's rules, standard actions and shared names. Reports every error it finds. */
export function loadCaseDir(caseDir: string, worldRulesPath = DEFAULT_WORLD_RULES, settingsDir?: string): LoadResult {
  const shared = loadSharedRules(worldRulesPath);
  if (!shared.rules) return { ok: false, errors: shared.errors };
  const { raw, errors } = readCaseDir(caseDir, settingsDir);
  if (!raw) return { ok: false, errors };
  const r = buildCase(raw, shared.rules.worldRules, undefined, shared.rules.standardActions, shared.rules.vocabulary);
  return errors.length > 0 ? { ok: false, errors: [...errors, ...(r.ok ? [] : r.errors)] } : r;
}

/** Every case folder in the repository, in order. */
export function caseDirs(root = "cases"): string[] {
  return readdirSync(root)
    .filter((d) => existsSync(join(root, d, "manifest.json")))
    .sort()
    .map((d) => `${root}/${d}`);
}

/** Loads and bakes a case folder, throwing on any error. For tools and tests that need a ready case. */
export function loadAndBake(caseDir: string, worldRulesPath = DEFAULT_WORLD_RULES, settingsDir?: string): BakedCase {
  const fmt = (errs: readonly LoadError[]) => errs.map(formatError).join("\n");
  const r = loadCaseDir(caseDir, worldRulesPath, settingsDir);
  if (!r.ok) throw new Error(fmt(r.errors));
  const b = bakeCase(r.case);
  if (!b.ok) throw new Error(fmt(b.errors));
  return b.baked;
}

/** Loads, bakes and validates a case folder against the campaign world rules and standard actions. */
export function checkCase(caseDir: string, worldRulesPath = DEFAULT_WORLD_RULES, opts: CheckOptions = {}): CheckReport {
  const result = loadCaseDir(caseDir, worldRulesPath, opts.settingsDir);
  if (!result.ok) return fail(result.errors, caseDir);
  const loaded = result.case;

  const bake = bakeCase(loaded);
  if (!bake.ok) return fail(bake.errors, caseDir);
  const baked = bake.baked;

  const findings = validateCase(baked);
  const errors: LoadError[] = findings.filter((f) => f.severity === "error");
  const warnings: Finding[] = [
    ...loaded.warnings.map((w) => ({ ...w, severity: "warning" as const, check: "load" })),
    ...findings.filter((f) => f.severity === "warning"),
  ];

  for (let i = 1; i <= (opts.seeds ?? 0); i++) {
    const seed = `${baked.bake.seed}~${i}`;
    const alt = bakeCase(loaded, { seed });
    const altErrors = alt.ok ? validateCase(alt.baked).filter((f) => f.severity === "error") : alt.errors;
    errors.push(...altErrors.map((e) => ({ file: e.file, path: e.path, message: `[seed ${seed}] ${e.message}` })));
  }

  let written: string | undefined;
  if (opts.outDir && errors.length === 0) written = writeBaked(baked, opts.outDir);

  if (errors.length > 0) {
    const failed = fail(errors, caseDir);
    const extra = [...warningLines(warnings), ...(opts.copresence ? copresenceLines(baked) : [])];
    return { ...failed, warnings, loaded, baked, text: [failed.text, ...extra].join("\n") };
  }
  return { ok: true, errors: [], warnings, loaded, baked, written, text: summary(caseDir, baked, warnings, opts, written) };
}

function warningLines(warnings: readonly Finding[]): string[] {
  return warnings.map((w) => `  warning: ${formatError(w)}`);
}

/** Co-presence over the baseline run's log, so events the world appends after T0 are included. */
function copresenceLines(b: BakedCase): string[] {
  let withRun = b;
  try {
    withRun = withRunEvents(b, baselineRun(b));
  } catch {
    // The baseline run failed (reported as an error): fall back to the baked log.
  }
  const notes = formatCopresence(withRun, findCopresence(withRun));
  return [`  co-presence: ${notes.length} pair${notes.length === 1 ? "" : "s"} placed together with no event between them`, ...notes.map((n) => `    ${n}`)];
}

function fail(errors: LoadError[], caseDir: string): CheckReport {
  const lines = [`✗ ${caseDir}: ${errors.length} error${errors.length === 1 ? "" : "s"}`, ...errors.map((e) => `  ${formatError(e)}`)];
  return { ok: false, errors, warnings: [], text: lines.join("\n") };
}

function writeBaked(b: BakedCase, outDir: string): string {
  const dir = join(outDir, b.manifest.id);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "baked.json");
  const list = (items: readonly unknown[]) => (items.length ? `[\n${items.map((x) => `    ${JSON.stringify(x)}`).join(",\n")}\n  ]` : "[]");
  const text = [
    "{",
    `  "case": ${JSON.stringify(b.manifest.id)},`,
    `  "seed": ${JSON.stringify(b.bake.seed)},`,
    `  "hash": ${JSON.stringify(b.bake.hash)},`,
    `  "generatedEntities": ${list(b.generatedEntities)},`,
    `  "events": ${list(b.events)}`,
    "}",
    "",
  ].join("\n");
  writeFileSync(file, text, "utf8");
  return file;
}

function summary(caseDir: string, b: BakedCase, warnings: Finding[], opts: CheckOptions, written?: string): string {
  const authoredEntities = b.entities.size - b.characters.size - b.generatedEntities.length;
  const rows: [string, number | string][] = [
    ["entities", authoredEntities],
    ["characters", b.characters.size],
    ["facts", b.facts.size],
    ["events (authored)", b.bake.authoredEvents],
    ["series", b.series.length],
    ["events (series)", b.bake.seriesEvents],
    ["behavior rules", b.behaviorRules.length],
    ["scheduled changes", b.schedule.length],
    ["actions", b.actions.size],
    ["counters", b.manifest.counters.length],
    ["outcomes", b.outcomes.length],
    ["overrides", b.overrides.length],
    ["travel entries", b.travel.length],
    ["generators", b.generators.length],
    ["questions", b.topics.length],
    ["interview texts", b.interviewText.size],
  ];
  const lines = [`✓ ${caseDir}: ${b.manifest.id} "${b.manifest.title}" is valid`];
  if (b.setting) lines.push(`  setting             ${b.setting.id} "${b.setting.name}"`);
  for (const [label, n] of rows) lines.push(`  ${label.padEnd(20)} ${n}`);

  lines.push(`  baked (seed "${b.bake.seed}", hash ${b.bake.hash.slice(0, 12)})`);
  lines.push(`    ${"events (generated)".padEnd(18)} ${b.bake.generatedEvents}`);
  lines.push(`    ${"events (derived)".padEnd(18)} ${b.bake.derivedEvents}`);
  lines.push(`    ${"entities (generated)".padEnd(18)} ${b.bake.generatedEntities}`);
  for (const [id, s] of Object.entries(b.bake.generators)) {
    const perHour = s.minutes > 0 ? ((s.events * 60) / s.minutes).toFixed(1) : "0";
    lines.push(`    ${id}: ${s.events} events, ${perHour}/h average`);
  }
  if (b.bake.generatedEntities > 0) {
    const sightings = new Map<string, number>();
    for (const e of b.events) if (e.type === "vehicle_pass" && b.generatedBy.has(e.id)) sightings.set(e.actors[0]!, (sightings.get(e.actors[0]!) ?? 0) + 1);
    const repeat = [...sightings.values()].filter((n) => n > 1).length;
    lines.push(`    vehicles seen more than once: ${repeat} of ${sightings.size}`);
  }

  const awaiting = Object.entries(b.vocabularyUse).filter(([owner]) => !isImplemented(owner));
  if (awaiting.length) {
    lines.push(`  awaiting subsystem (names registered, records not built yet):`);
    for (const [owner, names] of awaiting) lines.push(`    ${owner}: ${names.join(", ")}`);
  }
  if (opts.seeds) lines.push(`  ${opts.seeds} other seed${opts.seeds === 1 ? "" : "s"} baked and validated`);
  lines.push(...warningLines(warnings));
  if (opts.copresence) lines.push(...copresenceLines(b));
  if (written) lines.push(`  wrote ${written}`);
  return lines.join("\n");
}
