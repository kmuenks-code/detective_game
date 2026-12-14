import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { RawCaseFiles, RawFile, RawSettingFiles } from "../engine/load/case-package";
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

/** Where setting packages live: `settings/<id>/`, next to `rules/`. */
export const DEFAULT_SETTINGS_DIR = "settings";

/** Reads a case package folder into RawCaseFiles (the pure loader in engine/ does the rest), with the setting its manifest names. */
export function readCaseDir(caseDir: string, settingsDir = DEFAULT_SETTINGS_DIR): { raw?: RawCaseFiles; errors: LoadError[] } {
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

  const data = manifest.file!.data as Record<string, unknown> | null;
  const settingId = typeof data === "object" && data !== null ? data["setting"] : undefined;
  let setting: RawSettingFiles | undefined;
  if (typeof settingId === "string" && /^[a-z][a-z0-9_]*$/.test(settingId)) {
    const r = readSettingDir(join(settingsDir, settingId), `${settingsDir.split(sep).join("/").replace(/\/+$/, "")}/${settingId}`);
    errors.push(...r.errors);
    setting = r.setting;
  }
  return { raw: { manifest: manifest.file!, files, setting }, errors };
}

/** Reads a setting package folder. `root` is how its files are shown in messages. */
export function readSettingDir(dir: string, root: string): { setting?: RawSettingFiles; errors: LoadError[] } {
  if (!existsSync(join(dir, "setting.json"))) return { errors: [] }; // the loader reports the missing setting
  const errors: LoadError[] = [];
  const manifest = readJsonFile(join(dir, "setting.json"), `${root}/setting.json`);
  if (manifest.error) return { errors: [manifest.error] };
  const files: RawFile[] = [];
  for (const rel of listJson(dir, dir)) {
    if (rel === "setting.json") continue;
    const r = readJsonFile(join(dir, rel), rel);
    if (r.error) errors.push({ ...r.error, file: `${root}/${rel}` });
    else files.push(r.file!);
  }
  return { setting: { root, manifest: { path: "setting.json", data: manifest.file!.data }, files }, errors };
}
