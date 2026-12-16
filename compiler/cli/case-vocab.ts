/**
 * Usage: npm run case:vocab -- [case-dir]
 * Lists every event type, link, attribute, source type and kind of record case data can use, with
 * what it means. With a case, also the names it and its setting declare in `vocabulary/`.
 */
import { formatError } from "../../engine/load/errors";
import { DEFAULT_WORLD_RULES, loadSharedRules, loadCaseDir } from "../check-case";
import { CaseVocabulary } from "../../engine/subsystems/case-vocabulary";
import { listVocabulary } from "../vocab-list";

const args = process.argv.slice(2);
if (args.length > 1 || args[0]?.startsWith("--")) {
  console.error("Usage: npm run case:vocab -- [case-dir]");
  process.exit(2);
}

if (args[0] !== undefined) {
  const r = loadCaseDir(args[0]);
  if (!r.ok) {
    console.error(r.errors.map(formatError).join("\n"));
    process.exit(1);
  }
  console.log(listVocabulary(r.case.vocabulary));
} else {
  const shared = loadSharedRules(DEFAULT_WORLD_RULES);
  if (!shared.rules) {
    console.error(shared.errors.map(formatError).join("\n"));
    process.exit(1);
  }
  console.log(listVocabulary(new CaseVocabulary(shared.rules.vocabulary)));
}
