import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bakeCase, type BakedCase } from "../engine/bake/bake";
import { buildCase, parseWorldRules, type LoadedCase } from "../engine/load/case-package";
import { formatError, type LoadError } from "../engine/load/errors";
import { EVENT_TYPES } from "../engine/model/event-types";
import { readCaseDir, readJsonFile } from "./read-case";
import { validateBaked, type Finding } from "./validate";

export const DEFAULT_WORLD_RULES = "rules/world-rules.json";

export interface CheckOptions {
  /** Also bake and validate this many other seeds (any seed should give a valid world). */
  seeds?: number;
  /** Write `<outDir>/<case-id>/baked.json`. */
  outDir?: string | undefined;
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

/** Loads, bakes and validates a case folder against the campaign world rules. */
export function checkCase(caseDir: string, worldRulesPath = DEFAULT_WORLD_RULES, opts: CheckOptions = {}): CheckReport {
  const rulesFile = readJsonFile(worldRulesPath, worldRulesPath);
  if (rulesFile.error) return fail([rulesFile.error], caseDir);
  const rules = parseWorldRules(rulesFile.file!);
  if (!rules.rules) return fail(rules.errors, caseDir);

  const { raw, errors: readErrors } = readCaseDir(caseDir);
  if (!raw) return fail(readErrors, caseDir);

  const result = buildCase(raw, rules.rules);
  const loadErrors = [...readErrors, ...(result.ok ? [] : result.errors)];
  if (!result.ok || loadErrors.length > 0) return fail(loadErrors, caseDir);
  const loaded = result.case;

  const bake = bakeCase(loaded);
  if (!bake.ok) return fail(bake.errors, caseDir);
  const baked = bake.baked;

  const findings = validateBaked(baked);
  const errors: LoadError[] = findings.filter((f) => f.severity === "error");
  const warnings = findings.filter((f) => f.severity === "warning");

  for (let i = 1; i <= (opts.seeds ?? 0); i++) {
    const seed = `${baked.bake.seed}~${i}`;
    const alt = bakeCase(loaded, { seed });
    const altErrors = alt.ok ? validateBaked(alt.baked).filter((f) => f.severity === "error") : alt.errors;
    errors.push(...altErrors.map((e) => ({ file: e.file, path: e.path, message: `[seed ${seed}] ${e.message}` })));
  }

  let written: string | undefined;
  if (opts.outDir && errors.length === 0) written = writeBaked(baked, opts.outDir);

  if (errors.length > 0) return { ...fail(errors, caseDir), warnings, loaded, baked };
  return { ok: true, errors: [], warnings, loaded, baked, written, text: summary(caseDir, baked, warnings, opts, written) };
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
    ["behavior rules", b.behaviorRules.length],
    ["scheduled changes", b.schedule.length],
    ["actions", b.actions.size],
    ["counters", b.manifest.counters.length],
    ["outcomes", b.outcomes.length],
    ["overrides", b.overrides.length],
    ["travel entries", b.travel.length],
    ["generators", b.generators.length],
  ];
  const lines = [`✓ ${caseDir}: ${b.manifest.id} "${b.manifest.title}" is valid`];
  for (const [label, n] of rows) lines.push(`  ${label.padEnd(20)} ${n}`);

  lines.push(`  baked (seed "${b.bake.seed}", hash ${b.bake.hash.slice(0, 12)})`);
  lines.push(`    ${"events (generated)".padEnd(18)} ${b.bake.generatedEvents}`);
  lines.push(`    ${"vehicles (generated)".padEnd(18)} ${b.bake.generatedEntities}`);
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

  const unregistered = [...new Set(b.events.map((e) => e.type).filter((t) => !EVENT_TYPES[t]))].sort();
  if (unregistered.length) lines.push(`  unregistered event types (treated as colocated): ${unregistered.join(", ")}`);
  if (opts.seeds) lines.push(`  ${opts.seeds} other seed${opts.seeds === 1 ? "" : "s"} baked and validated`);
  if (b.skipped.length) lines.push(`  not loaded yet:    ${b.skipped.join(", ")}`);
  for (const w of warnings) lines.push(`  warning: ${formatError(w)}`);
  if (written) lines.push(`  wrote ${written}`);
  return lines.join("\n");
}
