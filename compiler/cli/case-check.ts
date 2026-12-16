/**
 * Usage: npm run case:check -- [case-dir] [more case dirs] [--rules <world-rules.json>] [--seeds N] [--out <dir>]
 * Loads, bakes and validates each case package (without any named: every one in cases/). Exits 1 on
 * any error.
 *   --seeds N   also bake and validate N other seeds (any seed should give a valid world)
 *   --out dir   write <dir>/<case-id>/baked.json
 *   --copresence  list characters placed together with no event between them
 */
import { caseDirs, checkCase, DEFAULT_WORLD_RULES } from "../check-case";

const USAGE = "Usage: npm run case:check -- [case-dir] [more case dirs] [--rules <world-rules.json>] [--seeds N] [--out <dir>] [--copresence]";

const args = process.argv.slice(2);
const flags = new Map<string, string>();
const named: string[] = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i]!;
  if (a === "--rules" || a === "--seeds" || a === "--out") {
    const v = args[++i];
    if (v === undefined) {
      console.error(`${a} needs a value\n${USAGE}`);
      process.exit(2);
    }
    flags.set(a, v);
  } else if (a === "--copresence") flags.set(a, "1");
  else if (a.startsWith("--")) {
    console.error(`Unknown option ${a}\n${USAGE}`);
    process.exit(2);
  } else named.push(a);
}

const seeds = flags.has("--seeds") ? Number(flags.get("--seeds")) : 0;
if (!Number.isInteger(seeds) || seeds < 0) {
  console.error(USAGE);
  process.exit(2);
}

let failed = false;
for (const dir of named.length > 0 ? named : caseDirs()) {
  const report = checkCase(dir, flags.get("--rules") ?? DEFAULT_WORLD_RULES, { seeds, outDir: flags.get("--out"), copresence: flags.has("--copresence") });
  console.log(report.text);
  if (!report.ok) failed = true;
}
process.exit(failed ? 1 : 0);
