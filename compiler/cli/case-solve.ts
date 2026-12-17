/**
 * Usage: npm run case:solve -- [case-dir] [more case dirs] [--rules <world-rules.json>] [--write <file>]
 * Proves that a case can be solved by playing it (docs/CASE_AUTHORING.md §12.5): every main fact in two
 * ways, lawfully, and the best ending in time. Without a case named: every one in cases/. Takes
 * minutes for a full case. Exits 1 if a check fails.
 *   --write file   save the run that reached the best ending, for `case:run --script` (one case only)
 */
import { writeFileSync } from "node:fs";
import { caseDirs, DEFAULT_WORLD_RULES, loadAndBake } from "../check-case";
import { formatSolution } from "../solve/report";
import { solveCase } from "../solve/solve";

const USAGE = "Usage: npm run case:solve -- [case-dir] [more case dirs] [--rules <world-rules.json>] [--write <file>]";

const args = process.argv.slice(2);
const flags = new Map<string, string>();
const named: string[] = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i]!;
  if (a === "--rules" || a === "--write") {
    const v = args[++i];
    if (v === undefined) {
      console.error(`${a} needs a value\n${USAGE}`);
      process.exit(2);
    }
    flags.set(a, v);
  } else if (a.startsWith("--")) {
    console.error(`Unknown option ${a}\n${USAGE}`);
    process.exit(2);
  } else named.push(a);
}
const file = flags.get("--write");
if (file !== undefined && named.length !== 1) {
  console.error(`--write needs exactly one case\n${USAGE}`);
  process.exit(2);
}

let failed = false;
for (const dir of named.length > 0 ? named : caseDirs()) {
  const b = loadAndBake(dir, flags.get("--rules") ?? DEFAULT_WORLD_RULES);
  const solution = solveCase(b, (line) => console.error(`  ${line}`));
  console.log(formatSolution(b, solution));
  if (!solution.ok) failed = true;
  const run = solution.best.calm;
  if (file === undefined) continue;
  if (run) {
    writeFileSync(file, `${JSON.stringify({ description: `Reaches the best ending. Made by case:solve.`, commands: run.commands }, null, 2)}\n`);
    console.log(`\nThe run is in ${file}`);
  } else console.log("\nNothing written: no run reaches the best ending");
}
process.exit(failed ? 1 : 0);
