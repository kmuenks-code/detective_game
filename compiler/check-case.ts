import { buildCase, parseWorldRules, type LoadedCase } from "../engine/load/case-package";
import { formatError, type LoadError } from "../engine/load/errors";
import { readCaseDir, readJsonFile } from "./read-case";

export const DEFAULT_WORLD_RULES = "rules/world-rules.json";

export interface CheckReport {
  ok: boolean;
  errors: LoadError[];
  loaded?: LoadedCase;
  /** Human-readable report, as printed by `npm run case:check`. */
  text: string;
}

/** Loads and validates a case folder against the campaign world rules. */
export function checkCase(caseDir: string, worldRulesPath = DEFAULT_WORLD_RULES): CheckReport {
  const rulesFile = readJsonFile(worldRulesPath, worldRulesPath);
  if (rulesFile.error) return fail([rulesFile.error], caseDir);
  const rules = parseWorldRules(rulesFile.file!);
  if (!rules.rules) return fail(rules.errors, caseDir);

  const { raw, errors: readErrors } = readCaseDir(caseDir);
  if (!raw) return fail(readErrors, caseDir);

  const result = buildCase(raw, rules.rules);
  const errors = [...readErrors, ...(result.ok ? [] : result.errors)];
  if (!result.ok || errors.length > 0) return fail(errors, caseDir);

  return { ok: true, errors: [], loaded: result.case, text: summary(caseDir, result.case) };
}

function fail(errors: LoadError[], caseDir: string): CheckReport {
  const lines = [`✗ ${caseDir}: ${errors.length} error${errors.length === 1 ? "" : "s"}`, ...errors.map((e) => `  ${formatError(e)}`)];
  return { ok: false, errors, text: lines.join("\n") };
}

function summary(caseDir: string, c: LoadedCase): string {
  const rows: [string, number][] = [
    ["entities", c.entities.size - c.characters.size],
    ["characters", c.characters.size],
    ["facts", c.facts.size],
    ["events", c.events.length],
    ["behavior rules", c.behaviorRules.length],
    ["scheduled changes", c.schedule.length],
    ["actions", c.actions.size],
    ["counters", c.manifest.counters.length],
    ["outcomes", c.outcomes.length],
    ["overrides", c.overrides.length],
  ];
  const lines = [`✓ ${caseDir}: ${c.manifest.id} "${c.manifest.title}" is valid`];
  for (const [label, n] of rows) lines.push(`  ${label.padEnd(18)} ${n}`);
  if (c.skipped.length) lines.push(`  not loaded yet:    ${c.skipped.join(", ")}`);
  return lines.join("\n");
}
