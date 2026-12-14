import { readCaseDir, readJsonFile } from "../compiler/read-case";
import { parseWorldRules, type RawCaseFiles } from "../engine/load/case-package";
import type { WorldRules } from "../engine/model/world-rules";

export const TOY_CASE_DIR = "cases/case-000";
export const WORLD_RULES_PATH = "rules/world-rules.json";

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
