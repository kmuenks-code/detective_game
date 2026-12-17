import type { BakedCase } from "../bake/bake";
import type { EvidenceHidden, EvidenceView } from "../model/evidence";
import type { Fact } from "../model/fact";
import { isAccusation, type Accepted, type AssessmentRules, type FactAbsence, type Finding, type Sentence } from "../model/finding";
import type { FindingGrade, OverallGrade, UnsupportedReason } from "../model/grade";
import type { EvId, FactId } from "../model/ids";
import { isAnswered } from "../player/report";
import { citedSupport } from "../runtime/legal";
import type { Sim } from "../runtime/sim";
import { evidenceSpec } from "../subsystems/registry";
import { canonicalJson } from "../util/hash";

/**
 * Grading a filed report (DESIGN §6.7). Hidden: the player is told each finding's grade, how many
 * important matters the report leaves out, and one line on the whole. Never why a finding isn't
 * supported, so nothing tells a wrong one from one that is right but unproven.
 *
 * A finding is right if a true fact claims what it says, or, for an accusation, if the person is
 * charged with that offense. It is supported if enough of the records it cites show that fact.
 * A pure function of the baked case and the game state.
 */

export interface GradedFinding {
  id: string;
  grade: FindingGrade;
  reason?: UnsupportedReason;
  /** The matters it is about, right or wrong (`mattersOf`). */
  matters: ReadonlySet<string>;
}

export interface Assessment {
  findings: GradedFinding[];
  overall: OverallGrade;
  /** Critical facts about matters the report doesn't touch. */
  missing: number;
  /** Facts the report states and proves, sorted: what later cases can build on (DESIGN §11.4). */
  established: FactId[];
}

export function assess(sim: Sim): Assessment | undefined {
  const rules = sim.b.worldRules.assessment;
  const { player } = sim.s;
  if (!rules || player.filedAt === undefined) return undefined;
  const established = new Set<FactId>();
  const findings = player.findings
    .filter((f) => f.inReport)
    .map((f): GradedFinding => {
      const { reason, shown } = gradeFinding(sim, rules, f);
      for (const id of shown) established.add(id);
      return { id: f.id, grade: reason === undefined ? "supported" : "unsupported", matters: mattersOf(rules, f), ...(reason === undefined ? {} : { reason }) };
    });
  const touched = new Set(findings.flatMap((f) => [...f.matters]));
  const missing = [...sim.b.facts.values()].filter((f) => f.truth && f.importance === "critical" && ![...factMatters(sim.b, rules, f)].some((m) => touched.has(m))).length;
  return { findings, overall: overall(findings, missing), missing, established: [...established].sort() };
}

function overall(findings: readonly GradedFinding[], missing: number): OverallGrade {
  const counted = findings.filter((f) => f.reason !== "untracked");
  const supported = counted.filter((f) => f.grade === "supported").length;
  const wrong = counted.filter((f) => f.reason === "wrong").length;
  if (counted.length === 0) return "nothing";
  if (wrong === counted.length) return "not_borne_out";
  if (wrong > 0) return "partly";
  if (supported === 0) return "luck";
  if (supported < counted.length) return "unproven";
  return missing > 0 ? "partly" : "well_supported";
}

// ---------- What a finding and a fact are about ----------

/**
 * A matter is a sentence and who or what it is about. It depends only on what the report says,
 * never on whether that is right, so the number of matters left out can't tell a wrong finding
 * from an unproven one.
 */
const matterKey = (s: Sentence, about: string) => (s.matter === undefined ? s.id : `${s.id}|${about}`);

const sentenceOf = (rules: AssessmentRules, id: string): Sentence => rules.sentences.find((s) => s.id === id)!;

function mattersOf(rules: AssessmentRules, f: Finding): Set<string> {
  const s = sentenceOf(rules, f.sentence);
  const about = s.matter === undefined ? "" : f.answers[s.matter]!;
  return new Set((Array.isArray(about) ? about : [String(about)]).map((x) => matterKey(s, x)));
}

/** Every matter a fact can be stated under. */
export function factMatters(b: BakedCase, rules: AssessmentRules, fact: Fact): Set<string> {
  const out = new Set<string>();
  for (const c of fact.claims) {
    const s = sentenceOf(rules, c.sentence);
    const about = s.matter === undefined ? [""] : c.answers[s.matter];
    if (Array.isArray(about)) for (const x of about) out.add(matterKey(s, x));
  }
  const accusation = rules.sentences.find(isAccusation);
  if (!accusation) return out;
  for (const ch of b.characters.values()) for (const c of ch.charges ?? []) if (c.facts.includes(fact.id)) out.add(matterKey(accusation, c.charge));
  return out;
}

// ---------- One finding ----------

interface Graded {
  /** Absent: it is supported. */
  reason?: UnsupportedReason;
  /** The facts it proves. */
  shown: readonly FactId[];
}

function gradeFinding(sim: Sim, rules: AssessmentRules, f: Finding): Graded {
  const s = sentenceOf(rules, f.sentence);
  const right = statedBy(sim, rules, s, f);
  if (right.length === 0) return { reason: s.clears && !isCharged(sim, f) ? "untracked" : "wrong", shown: [] };
  // The same words can rest on several things someone did: the best proven one counts.
  const results = right.map((facts) => prove(sim, s, f, facts));
  return results.find((r) => r.reason === undefined) ?? results[0]!;
}

const isCharged = (sim: Sim, f: Finding) => Object.values(f.answers).some((v) => Array.isArray(v) && v.some((id) => (sim.b.characters.get(id)?.charges ?? []).length > 0));

/** The sets of facts a finding states: none if it is wrong. */
function statedBy(sim: Sim, rules: AssessmentRules, s: Sentence, f: Finding): (readonly FactId[])[] {
  const out: (readonly FactId[])[] = [];
  if (isAccusation(s)) {
    const answer = (type: string) => f.answers[s.blanks.find((b) => b.type === type)!.key];
    const [who] = answer("entity") as string[];
    for (const c of sim.b.characters.get(who!)?.charges ?? []) if (c.charge === answer("offense")) out.push(c.facts);
  }
  for (const fact of sim.b.facts.values()) {
    const states = fact.claims.some((c) => c.sentence === s.id && s.blanks.every((b) => accepts(c.answers[b.key]!, f.answers[b.key]!, rules.timeTolerance)));
    if (states) out.push([fact.id]);
  }
  return out;
}

/** Whether everything that fills a blank is right. */
function accepts(right: Accepted, given: Finding["answers"][string], tolerance: number): boolean {
  if (typeof given === "number") {
    if (Array.isArray(right)) return false;
    const { from, to } = "at" in right ? { from: right.at, to: right.at } : right;
    return given >= from - tolerance && given <= to + tolerance;
  }
  return Array.isArray(right) && (Array.isArray(given) ? given : [given]).every((x) => right.includes(x));
}

/** Something cited that speaks for a fact: a record, or a check that came back empty. */
export interface Proof {
  /** What it shows by itself. */
  shows: readonly FactId[];
  /** What it only points to. */
  points: readonly FactId[];
  /** The subsystem it is from: pointers count together only if they are of different kinds. */
  kind: string;
  testimony: boolean;
  improper: boolean;
}

function prove(sim: Sim, s: Sentence, f: Finding, facts: readonly FactId[]): Graded {
  if (f.evidence.length + f.checks.length === 0) return { reason: "uncited", shown: [] };
  const proofs = proofsOf(sim, f.evidence, f.checks, facts);
  const good = proofs.filter((p) => !p.improper);
  const complete = (list: readonly Proof[]) => isComplete(s, facts, list);
  const enough = (list: readonly Proof[]) => isEnough(s, facts, list);
  if (enough(good)) return { shown: facts };
  const ifShown = good.map((p) => ({ ...p, shows: [...p.shows, ...p.points] }));
  const reason = enough(proofs) ? "improper" : good.length === 0 ? "unrelated" : complete(good) ? "testimony_only" : complete(ifShown) ? "only_points" : "too_few";
  return { reason, shown: [] };
}

/** Whether one of these shows the fact, or enough kinds of them point to it. */
const isShown = (s: Sentence, fact: FactId, list: readonly Proof[]) => list.some((p) => p.shows.includes(fact)) || new Set(list.filter((p) => p.points.includes(fact)).map((p) => p.kind)).size >= s.pointerKinds;

/** Whether these are as many as the sentence takes and, for a charge made up of several facts, show each of them. */
const isComplete = (s: Sentence, facts: readonly FactId[], list: readonly Proof[]) => list.length >= s.records && facts.every((x) => isShown(s, x, list));

/** Whether these prove a finding with this sentence, which states these facts. */
export const isEnough = (s: Sentence, facts: readonly FactId[], list: readonly Proof[]): boolean => isComplete(s, facts, list) && (s.testimonyAlone || list.some((p) => !p.testimony));

/** What these records and checks show of these facts, or point to. Only for tools: `case:solve` has to judge as the report does. */
export const proofsOf = (sim: Sim, ids: readonly EvId[], checks: readonly number[], facts: readonly FactId[]): Proof[] => [...recordProofs(sim, ids, facts), ...checkProofs(sim, checks, facts)];

/** Which of these facts a record only points to, whatever its events establish. */
export const pointsTo = (sim: Sim, view: EvidenceView, hidden: EvidenceHidden, facts: readonly FactId[]): FactId[] => facts.filter((f) => sim.b.facts.get(f)!.pointers.some((m) => sim.matches(view, hidden, m)));

/** The cited records that speak for any of these facts. Two records of the very same thing count once. */
function recordProofs(sim: Sim, ids: readonly EvId[], facts: readonly FactId[]): Proof[] {
  const out = new Map<string, Proof>();
  for (const { id, supports, improper } of citedSupport(sim, ids)) {
    const { item } = sim.s.player.evidence[id]!;
    const hidden = sim.s.world.evidenceProvenance[id]!;
    const points = pointsTo(sim, item, hidden, facts);
    const shows = facts.filter((x) => supports.includes(x) && !points.includes(x));
    if (shows.length + points.length === 0) continue;
    const key = `${item.category}/${item.subtype}|${[...hidden.derivedFrom].sort().join()}`;
    const had = out.get(key);
    if (had && improper && !had.improper) continue;
    // Somebody can say several things about one event: one record, for all they say.
    const also = had && had.improper === improper ? had : undefined;
    const all = facts.filter((x) => shows.includes(x) || also?.shows.includes(x));
    out.set(key, { shows: all, points: facts.filter((x) => !all.includes(x) && (points.includes(x) || also?.points.includes(x))), kind: item.category, improper, testimony: evidenceSpec(sim.b.vocabulary, item.category, item.subtype)?.testimony === true });
  }
  return [...out.values()];
}

/** The cited checks that show any of these facts by what they didn't find. */
function checkProofs(sim: Sim, seqs: readonly number[], facts: readonly FactId[]): Proof[] {
  return seqs.flatMap((seq) => {
    const empty = (id: FactId, pointsOnly: boolean) => sim.b.facts.get(id)!.absences.some((a) => a.pointsOnly === pointsOnly && cameBackEmpty(sim, seq, a));
    const shows = facts.filter((id) => empty(id, false));
    const points = facts.filter((id) => !shows.includes(id) && empty(id, true));
    if (shows.length + points.length === 0) return [];
    const kind = sim.b.actions.get(sim.s.player.log[seq]!.actionId)!.subsystem;
    return [{ shows, points, kind, testimony: false, improper: sim.s.world.improperRequests[String(seq)] !== undefined }];
  });
}

/** Whether a check was this one, covered what it had to, and found nothing there. */
export function cameBackEmpty(sim: Sim, seq: number, a: FactAbsence): boolean {
  const { player, world } = sim.s;
  const entry = player.log[seq];
  if (!entry || entry.actionId !== a.action || (a.target !== undefined && entry.target !== a.target) || !isAnswered(player, entry)) return false;
  const { during } = a;
  if (during && (entry.window ? entry.window.from > during.from || entry.window.to < during.to : entry.at < during.to)) return false;
  // What was overwritten before the request may have held something.
  const lost = player.inbox.flatMap((i) => (i.kind === "request" && i.seq === seq ? i.notes : [])).filter((n) => n.code === "overwritten");
  if (lost.some((n) => !during || (n.from <= during.to && n.to >= during.from))) return false;
  return !Object.values(world.evidenceProvenance).some((h) => {
    if (h.requestSeq !== seq) return false;
    const { item } = player.evidence[h.evidenceId]!;
    if (a.of?.subtype !== undefined && item.subtype !== a.of.subtype) return false;
    if (Object.entries(a.of?.data ?? {}).some(([k, vs]) => !vs.some((v) => canonicalJson(v) === canonicalJson(item.data[k] ?? null)))) return false;
    return !during || (item.eventTime !== undefined && item.eventTime >= during.from && item.eventTime <= during.to);
  });
}
