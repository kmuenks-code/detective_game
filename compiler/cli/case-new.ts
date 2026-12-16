/**
 * Usage: npm run case:new -- <case-id> [--setting <setting>]
 * Starts a case: copies templates/case/ to cases/<case-id>/ and checks it. It loads and plays as it
 * is; everything marked PLACEHOLDER is for the author to replace (docs/CASE_AUTHORING.md, "From idea
 * to case").
 */
import { checkCase } from "../check-case";
import { newCase } from "../new-case";

const USAGE = "Usage: npm run case:new -- <case-id> [--setting <setting>]     e.g. npm run case:new -- case-003 --setting bellwether";

const args = process.argv.slice(2);
let id: string | undefined;
let setting: string | undefined;
let bad = false;
for (let i = 0; i < args.length; i++) {
  const a = args[i]!;
  if (a === "--setting" && args[i + 1] !== undefined) setting = args[++i];
  else if (!a.startsWith("--") && id === undefined) id = a;
  else bad = true;
}
if (bad || id === undefined) {
  console.error(USAGE);
  process.exit(2);
}

const r = newCase({ id, setting });
if (r.dir === undefined) {
  console.error(r.error);
  process.exit(1);
}
const report = checkCase(r.dir);
console.log(report.text);
console.log(`\nMade ${r.dir}. Replace every PLACEHOLDER, then: npm run case:check -- ${r.dir.split("\\").join("/")}`);
process.exit(report.ok ? 0 : 1);
