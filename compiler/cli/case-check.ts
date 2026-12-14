/**
 * Usage: npm run case:check -- <case-dir> [--rules <world-rules.json>]
 * Loads and validates a case package. Exits 1 on any error.
 */
import { checkCase, DEFAULT_WORLD_RULES } from "../check-case";

const args = process.argv.slice(2);
const rulesFlag = args.indexOf("--rules");
const rulesPath = rulesFlag >= 0 ? args[rulesFlag + 1] : DEFAULT_WORLD_RULES;
const caseDirs = rulesFlag >= 0 ? args.filter((_, i) => i !== rulesFlag && i !== rulesFlag + 1) : args;

if (caseDirs.length === 0 || !rulesPath) {
  console.error("Usage: npm run case:check -- <case-dir> [more case dirs] [--rules <world-rules.json>]");
  process.exit(2);
}

let failed = false;
for (const dir of caseDirs) {
  const report = checkCase(dir, rulesPath);
  console.log(report.text);
  if (!report.ok) failed = true;
}
process.exit(failed ? 1 : 0);
