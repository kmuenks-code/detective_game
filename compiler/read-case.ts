import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { RawCaseFiles, RawFile } from "../engine/load/case-package";
import type { LoadError } from "../engine/load/errors";

/** Reads one JSON file. Parse errors become LoadErrors instead of exceptions. */
export function readJsonFile(absPath: string, displayPath: string): { file?: RawFile; error?: LoadError } {
  let text: string;
  try {
    text = readFileSync(absPath, "utf8");
  } catch (e) {
    return { error: { file: displayPath, path: "", message: `Can't read file: ${(e as Error).message}` } };
  }
  try {
    return { file: { path: displayPath, data: JSON.parse(text) as unknown } };
  } catch (e) {
    return { error: { file: displayPath, path: "", message: `Invalid JSON: ${(e as Error).message}` } };
  }
}

/** Every *.json file under `dir`, as forward-slash paths relative to `root`, sorted. */
function listJson(root: string, dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name);
    if (statSync(abs).isDirectory()) out.push(...listJson(root, abs));
    else if (name.endsWith(".json")) out.push(relative(root, abs).split(sep).join("/"));
  }
  return out.sort();
}

/** Reads a case package folder into RawCaseFiles (the pure loader in engine/ does the rest). */
export function readCaseDir(caseDir: string): { raw?: RawCaseFiles; errors: LoadError[] } {
  const errors: LoadError[] = [];
  const manifest = readJsonFile(join(caseDir, "manifest.json"), "manifest.json");
  if (manifest.error) return { errors: [manifest.error] };

  const files: RawFile[] = [];
  for (const rel of listJson(caseDir, caseDir)) {
    if (rel === "manifest.json") continue;
    const r = readJsonFile(join(caseDir, rel), rel);
    if (r.error) errors.push(r.error);
    else files.push(r.file!);
  }
  return { raw: { manifest: manifest.file!, files }, errors };
}
