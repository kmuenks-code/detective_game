import { isAccusation, type Accepted, type AssessmentRules, type FactClaim, type Sentence, type SentenceBlank } from "../model/finding";
import { pathsOf } from "../conditions/refs";
import { REPORT_OPERATORS } from "../model/condition";
import { ENTITY_ID_KIND, parseId } from "../model/ids";
import type { WorldRules } from "../model/world-rules";
import { evidenceOf } from "../subsystems/registry";
import type { CaseVocabulary } from "../subsystems/case-vocabulary";
import type { ParsedCase } from "./case-package";
import { formatPath, place, type DataPath, type LoadError } from "./errors";

/**
 * Checks of what findings are graded by (DESIGN §6.7), which need the effective world rules:
 *  - offenses people are charged with, and the sentences facts claim, are in the shared lists
 *  - a claim fills every blank of its sentence with the right kind of answer
 *  - only true facts can be claimed, and no two facts claim the same thing
 *  - a check that shows a fact by finding nothing can be made
 *  - a terminal ending doesn't wait for the report: it closes the case before there is one
 */
export function checkAssessment(parsed: ParsedCase, rules: WorldRules, vocabulary: CaseVocabulary): LoadError[] {
  const errors: LoadError[] = [];
  const err = (file: string, path: DataPath, message: string) => errors.push({ file, path: formatPath(path), message });
  const { facts, characters, hints, actions } = parsed.collections;
  const a = rules.assessment;

  for (const l of characters) {
    l.value.charges?.forEach((c, i) => {
      const at = place(l, ["charges", i, "charge"]);
      if (a && !a.offenses.some((o) => o.name === c.charge)) err(at.file, at.path, `"${c.charge}" is not an offense anyone can be accused of (rules/world-rules.json, assessment.offenses)`);
    });
  }
  if (!a) {
    for (const { value: f, file, path } of facts) if (f.claims.length > 0) err(file, [...path, "claims"], "World rules have no assessment section, so nothing can be claimed");
    for (const { file, path } of hints) err(file, path, "World rules have no assessment section, so there is no debrief");
    return errors;
  }

  parsed.manifest.outcomes.forEach((o, i) => {
    if (!o.terminal) return;
    for (const p of pathsOf(o.trigger, REPORT_OPERATORS, ["outcomes", i, "trigger"])) err("manifest.json", p, `A terminal ending closes the case before there is a report, so it can't ask about one: use "terminal": false`);
  });

  const taken: { fact: string; claim: FactClaim }[] = [];
  const known = new Map([...parsed.standardActions, ...actions.map((l) => l.value)].map((x) => [x.id as string, x]));
  for (const { value: f, file, path } of facts) {
    if (!f.truth && (f.claims.length > 0 || f.absences.length > 0 || f.pointers.length > 0)) err(file, path, "A false fact can't be shown, so it has no claims, absences or pointers");
    f.claims.forEach((c, i) => {
      const at = [...path, "claims", i];
      const s = a.sentences.find((x) => x.id === c.sentence);
      if (!s) return err(file, [...at, "sentence"], `Unknown sentence "${c.sentence}" (world rules have ${a.sentences.map((x) => x.id).join(", ")})`);
      for (const key of Object.keys(c.answers)) if (!s.blanks.some((b) => b.key === key)) err(file, [...at, "answers", key], `"${s.id}" has no blank "${key}"`);
      for (const b of s.blanks) {
        const v = c.answers[b.key];
        if (v === undefined) err(file, [...at, "answers"], `"${s.id}" needs an answer for "${b.key}"`);
        else for (const problem of answerProblems(b, v, a)) err(file, [...at, "answers", b.key], problem);
      }
      if (isAccusation(s)) return;
      const twin = taken.find((t) => t.fact !== f.id && overlaps(s, t.claim, c));
      if (twin) err(file, at, `"${twin.fact}" already claims this: one finding can't state two facts`);
      taken.push({ fact: f.id, claim: c });
    });
    f.absences.forEach((x, i) => {
      const at = [...path, "absences", i];
      const action = known.get(x.action);
      if (!action) return; // reported by the integrity check
      if (action.target && !x.target) err(file, at, `"${x.action}" is aimed at something: give the target`);
      if (!action.target && x.target) err(file, [...at, "target"], `"${x.action}" takes no target`);
      if (x.of?.subtype && !evidenceOf(vocabulary, action.subsystem)[x.of.subtype]) err(file, [...at, "of", "subtype"], `"${action.subsystem}" makes no "${x.of.subtype}" records`);
    });
  }
  return errors;
}

function answerProblems(b: SentenceBlank, v: Accepted, rules: AssessmentRules): string[] {
  if (b.type === "time") return Array.isArray(v) ? [`"${b.key}" is a time: write { "at": … } or { "from": …, "to": … }`] : [];
  if (!Array.isArray(v)) return [`"${b.key}" takes a list of accepted answers`];
  if (b.type === "entity") {
    const kinds = b.kinds.map((k) => ENTITY_ID_KIND[k]);
    return v.filter((x) => !kinds.includes(parseId(x)?.kind as never)).map((x) => `"${x}" can't fill "${b.key}" (takes ${b.kinds.join(", ")})`);
  }
  const allowed = b.type === "choice" ? b.options.map((o) => o.value) : rules.offenses.map((o) => o.name);
  return v.filter((x) => !allowed.includes(x)).map((x) => `"${x}" is not one of the choices (${allowed.join(", ")})`);
}

/** Whether one finding could match both claims. Times are compared as written: the tolerance is the player's. */
function overlaps(s: Sentence, x: FactClaim, y: FactClaim): boolean {
  if (x.sentence !== y.sentence) return false;
  return s.blanks.every((b) => {
    const [p, q] = [x.answers[b.key], y.answers[b.key]];
    if (p === undefined || q === undefined) return false;
    if (Array.isArray(p) && Array.isArray(q)) return p.some((i) => q.includes(i));
    if (Array.isArray(p) || Array.isArray(q)) return false;
    const [m, n] = [spanOf(p), spanOf(q)];
    return m.from <= n.to && n.from <= m.to;
  });
}

export const spanOf = (t: { at: number } | { from: number; to: number }) => ("at" in t ? { from: t.at, to: t.at } : t);
