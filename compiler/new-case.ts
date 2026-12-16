import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DEFAULT_SETTINGS_DIR } from "./read-case";

/** Where a new case is copied from: a small case that loads, plays and checks clean, all placeholders. */
export const TEMPLATE_DIR = "templates/case";
const TEMPLATE_ID = "case-NNN";

export interface NewCaseOptions {
  id: string;
  /** The setting it takes place in (`settings/<id>/`). Without one it is a town of its own. */
  setting?: string | undefined;
  casesDir?: string;
  settingsDir?: string;
  templateDir?: string;
}

/** Copies the template into `cases/<id>/`. Never writes over anything. */
export function newCase(o: NewCaseOptions): { dir?: string; error?: string } {
  const { id, setting, casesDir = "cases", settingsDir = DEFAULT_SETTINGS_DIR, templateDir = TEMPLATE_DIR } = o;
  if (!/^case-\d{3,}$/.test(id)) return { error: `A case id is "case-" and its number, e.g. case-003 (got "${id}")` };
  const dir = join(casesDir, id);
  if (existsSync(dir)) return { error: `${dir} already exists` };

  let asOf: string | undefined;
  if (setting !== undefined) {
    const file = join(settingsDir, setting, "setting.json");
    if (!/^[a-z][a-z0-9_]*$/.test(setting) || !existsSync(file)) {
      const known = existsSync(settingsDir) ? readdirSync(settingsDir).filter((s) => existsSync(join(settingsDir, s, "setting.json"))) : [];
      return { error: `There is no setting "${setting}" in ${settingsDir}/ (there is: ${known.join(", ") || "none"})` };
    }
    asOf = (JSON.parse(readFileSync(file, "utf8")) as { asOf?: string }).asOf;
  }

  for (const rel of filesIn(templateDir)) {
    let text = readFileSync(join(templateDir, rel), "utf8").replaceAll(TEMPLATE_ID, id);
    if (rel === "manifest.json" && setting !== undefined) text = intoSetting(text, setting, asOf);
    const to = join(dir, rel);
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, text, "utf8");
  }
  return { dir };
}

/** A case in a setting names it, has its plates, and starts on or after the date the setting's people are described at. */
function intoSetting(text: string, setting: string, asOf: string | undefined): string {
  const start = /"t0Calendar": "([^"T]+)T/.exec(text)?.[1];
  return text
    .replace(/^ *"plates":.*\r?\n/m, `  "setting": "${setting}",\n`)
    .replace(/"t0Calendar": "[^"T]+T/, (m) => (asOf !== undefined && start !== undefined && start < asOf ? `"t0Calendar": "${asOf}T` : m));
}

function filesIn(root: string, dir = ""): string[] {
  return readdirSync(join(root, dir)).sort().flatMap((name) => {
    const rel = dir === "" ? name : `${dir}/${name}`;
    return statSync(join(root, rel)).isDirectory() ? filesIn(root, rel) : [rel];
  });
}
