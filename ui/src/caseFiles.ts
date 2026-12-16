import type { CaseFiles, RawCaseFiles, RawFile, RawSettingFiles } from "../../engine/public";

/**
 * Case packages for the browser, mirroring compiler/read-case.ts: every JSON file under cases/,
 * settings/ and rules/, bundled by Vite. Paths are relative to the package root, sorted, so the
 * bake sees the same files in the same order as `case:check`.
 */

const caseJson = import.meta.glob<unknown>("../../cases/*/**/*.json", { eager: true, import: "default" });
const settingJson = import.meta.glob<unknown>("../../settings/*/**/*.json", { eager: true, import: "default" });
const rulesJson = import.meta.glob<unknown>("../../rules/*.json", { eager: true, import: "default" });

const CASES = "../../cases/";
const SETTINGS = "../../settings/";

function under(all: Record<string, unknown>, prefix: string): RawFile[] {
  return Object.entries(all)
    .filter(([k]) => k.startsWith(prefix))
    .map(([k, data]) => ({ path: k.slice(prefix.length), data }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

function setting(id: string): RawSettingFiles | undefined {
  const files = under(settingJson, `${SETTINGS}${id}/`);
  const manifest = files.find((f) => f.path === "setting.json");
  if (!manifest) return undefined;
  return { root: `settings/${id}`, manifest, files: files.filter((f) => f !== manifest) };
}

function rules(name: string): RawFile {
  return { path: `rules/${name}`, data: rulesJson[`../../rules/${name}`] };
}

export interface CaseEntry {
  id: string;
  title: string;
  files: CaseFiles;
}

/** Every case package in the repository, by folder name. */
export function listCases(): CaseEntry[] {
  const dirs = [...new Set(Object.keys(caseJson).map((k) => k.slice(CASES.length).split("/")[0]!))].sort();
  const out: CaseEntry[] = [];
  for (const dir of dirs) {
    const all = under(caseJson, `${CASES}${dir}/`);
    const manifest = all.find((f) => f.path === "manifest.json");
    if (!manifest) continue;
    const m = manifest.data as { id?: unknown; title?: unknown; setting?: unknown };
    const raw: RawCaseFiles = {
      manifest,
      files: all.filter((f) => f !== manifest),
      setting: typeof m.setting === "string" ? setting(m.setting) : undefined,
    };
    out.push({
      id: typeof m.id === "string" ? m.id : dir,
      title: typeof m.title === "string" ? m.title : dir,
      files: { case: raw, worldRules: rules("world-rules.json"), actions: rules("actions.json"), vocabulary: rules("vocabulary.json") },
    });
  }
  return out;
}
