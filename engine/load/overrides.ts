import { WorldRules, type RuleOverride } from "../model/world-rules";
import { formatPath, type LoadError, type Located } from "./errors";

/** Sections of world rules a case may override. */
const OVERRIDABLE = new Set(["retention", "requestTimes", "actionTimes", "legal", "travel", "reliability", "noise", "background"]);

/**
 * Applies overrides to the campaign world rules, in order, and re-validates the result. Returns the
 * effective rules the case runs with. A setting's overrides come first; a case may override the
 * same key again (with its own in-world reason), but no package may override a key twice.
 */
export function applyOverrides(
  base: WorldRules,
  overrides: readonly Located<RuleOverride>[],
  settingRoot?: string,
): { rules: WorldRules; errors: LoadError[] } {
  const errors: LoadError[] = [];
  const draft = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
  const seen = new Map<string, string>();

  for (const { value: o, file, path } of overrides) {
    const where = { file, path: formatPath([...path, "rule"]) };
    const segs = o.rule.split(".");
    if (!OVERRIDABLE.has(segs[0]!)) {
      errors.push({ ...where, message: `"${segs[0]}" can't be overridden. Overridable: ${[...OVERRIDABLE].join(", ")}` });
      continue;
    }
    const layer = settingRoot !== undefined && file.startsWith(`${settingRoot}/`) ? "setting" : "case";
    const prev = seen.get(`${layer}|${o.rule}`);
    if (prev) {
      errors.push({ ...where, message: `"${o.rule}" is already overridden in ${prev}` });
      continue;
    }
    seen.set(`${layer}|${o.rule}`, file);

    let node: Record<string, unknown> = draft;
    for (const seg of segs.slice(0, -1)) {
      const next = node[seg];
      if (next === undefined) node[seg] = {};
      else if (typeof next !== "object" || next === null || Array.isArray(next)) {
        errors.push({ ...where, message: `"${seg}" in "${o.rule}" is not a section` });
        node = {};
        break;
      }
      node = node[seg] as Record<string, unknown>;
    }
    node[segs[segs.length - 1]!] = o.value;
  }

  const parsed = WorldRules.safeParse(draft);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      errors.push({
        file: "overrides/",
        path: formatPath(issue.path),
        message: `World rules are invalid after overrides: ${issue.message}`,
      });
    }
    return { rules: base, errors };
  }
  return { rules: parsed.data, errors };
}
