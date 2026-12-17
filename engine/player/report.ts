import type { Answer, AssessmentRules, Finding, FindingData, Sentence, SentenceBlank } from "../model/finding";
import type { ActionLogEntry, PlayerState } from "../model/state";
import { labelIn, type QueryContext } from "../query/context";

/**
 * The player's findings (DESIGN §6.6, §6.7): checking them, and writing them out as sentences.
 * Reads only player data and the shared sentences: whether a finding is right is not known here.
 */

export interface FindingCheck {
  rules: AssessmentRules;
  ctx: QueryContext;
  holds: (evidenceId: string) => boolean;
  /** Whether the player can cite this action as a check. */
  isCheck: (seq: number) => boolean;
  findings: readonly Finding[];
}

/** Problems with a finding, in words for the player. `self`: the one being edited. */
export function checkFinding(f: FindingData, { rules, ctx, holds, isCheck, findings }: FindingCheck, self?: string): string[] {
  const s = rules.sentences.find((x) => x.id === f.sentence);
  if (!s) return [`There is no sentence "${f.sentence}"`];
  const errors = s.blanks.flatMap((b) => blankProblems(b, f.answers[b.key], rules, ctx));
  for (const key of Object.keys(f.answers)) if (!s.blanks.some((b) => b.key === key)) errors.push(`This sentence has no blank "${key}"`);
  for (const id of [...f.evidence, ...f.against]) if (!holds(id)) errors.push(`You don't hold record "${id}"`);
  if (f.evidence.some((id) => f.against.includes(id))) errors.push("A record can't speak both for and against it");
  for (const seq of f.checks) if (!isCheck(seq)) errors.push(`Action ${seq} isn't a check that came back, so it can't be cited`);
  if (new Set(f.evidence).size + new Set(f.checks).size > rules.maxCitations) errors.push(`A finding can cite at most ${rules.maxCitations} records and checks. Choose the ones that show it best.`);
  if (f.inReport) {
    const others = findings.filter((x) => x.inReport && x.id !== self);
    if (others.length >= rules.maxFindings) errors.push(`A report can hold at most ${rules.maxFindings} findings`);
    if (others.some((x) => x.sentence === f.sentence && sameAnswers(x.answers, f.answers))) errors.push("Your report already says that");
  }
  return errors;
}

function blankProblems(b: SentenceBlank, v: Answer | undefined, rules: AssessmentRules, ctx: QueryContext): string[] {
  const missing = [`Fill in "${b.label}"`];
  if (v === undefined) return missing;
  switch (b.type) {
    case "entity": {
      if (!Array.isArray(v)) return missing;
      if (!b.many && new Set(v).size > 1) return [`"${b.label}" takes one`];
      return v.flatMap((id) => {
        const e = ctx.entity(id);
        if (!e) return [`You don't know "${id}"`];
        return (b.kinds as readonly string[]).includes(e.kind) ? [] : [`"${e.label}" doesn't fit "${b.label}"`];
      });
    }
    case "time":
      return typeof v === "number" ? [] : missing;
    case "choice":
      return b.options.some((o) => o.value === v) ? [] : missing;
    case "offense":
      return rules.offenses.some((o) => o.name === v) ? [] : missing;
  }
}

const plain = (v: Answer) => (Array.isArray(v) ? [...new Set(v)].sort().join() : String(v));
const sameAnswers = (x: Finding["answers"], y: Finding["answers"]) => Object.keys(x).every((k) => y[k] !== undefined && plain(x[k]!) === plain(y[k]!));

/** The finding as stored: duplicates in its lists removed, order kept. */
export function normalizeFinding(id: string, at: number, f: FindingData): Finding {
  const answers = Object.fromEntries(Object.entries(f.answers).map(([k, v]) => [k, Array.isArray(v) ? [...new Set(v)] : v]));
  return { id, at, sentence: f.sentence, answers, reasoning: f.reasoning, evidence: [...new Set(f.evidence)], against: [...new Set(f.against)], checks: [...new Set(f.checks)], inReport: f.inReport };
}

export function nextFindingId(findings: readonly Finding[]): string {
  return `f${Math.max(0, ...findings.map((f) => Number(f.id.slice(1)))) + 1}`;
}

/** A sentence with its blanks filled in. A blank still open shows as "…". */
export function writeOut(s: Sentence, answers: Finding["answers"], ctx: QueryContext): string {
  return s.text.replace(/\{([^}]*)\}/g, (_, key: string) => {
    const b = s.blanks.find((x) => x.key === key)!;
    const v = answers[key];
    if (v === undefined || v === "" || (Array.isArray(v) && v.length === 0)) return "…";
    if (Array.isArray(v)) return listed(v.map((id) => labelIn(ctx, id)));
    if (typeof v === "number") return ctx.formatTime(v);
    return b.type === "choice" ? (b.options.find((o) => o.value === v)?.label ?? v) : v;
  });
}

const listed = (xs: readonly string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** Whether a request has had its answer: it isn't on its way, wasn't refused, and wasn't too broad to answer. */
export function isAnswered(player: Pick<PlayerState, "pendingRequests" | "inbox">, e: ActionLogEntry): boolean {
  if (e.result !== "ok" || e.filed || e.tooBroad) return false;
  if (player.pendingRequests.some((r) => r.seq === e.seq)) return false;
  return !player.inbox.some((i) => i.kind === "request" && i.seq === e.seq && i.notes.some((n) => n.code === "denied" || n.code === "too_many_matches"));
}
