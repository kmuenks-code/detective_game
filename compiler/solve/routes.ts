import type { BakedCase } from "../../engine/bake/bake";
import type { Condition } from "../../engine/model/condition";
import type { Accepted, Answer, Sentence } from "../../engine/model/finding";
import { isAccusation } from "../../engine/model/finding";
import type { CharId, FactId } from "../../engine/model/ids";
import { evidenceSpec } from "../../engine/subsystems/registry";
import { atom, contentOf, type Move, type Need } from "./moves";
import type { Pooled, Survey } from "./survey";

/**
 * Routes: how to get something, worked out backwards from the survey. First how early each thing can
 * be had if everything that can go on at once does, then the moves that get there. It is an estimate:
 * the replay says whether it works.
 */

/** One way to state a fact in the report. */
export interface Statement {
  sentence: Sentence;
  /** What the records have to show: one fact, or all those of a charge. */
  facts: readonly FactId[];
  answers: Readonly<Record<string, Answer>>;
  /** Whom and what it names. */
  names: readonly string[];
}

/** All of `parts`; of each, one of the alternatives; of that, every need. */
export type Goal = readonly (readonly (readonly Need[])[])[];

export interface Plan {
  /** Each move with what is wanted from it, in the order they could be made. */
  moves: readonly { move: Move; wants: ReadonlySet<string> }[];
  /** The requests, searches and interviews in it → their names. */
  leads: ReadonlyMap<string, { label: string; obvious: boolean }>;
}

export type Skip = (m: Move) => boolean;

interface Offer {
  move: number;
  at: number;
  needs: readonly number[];
  index: number;
  /** The atom as a game has it. */
  real: string;
  atom: number;
}

interface INeed {
  n: number;
  any: readonly (readonly number[])[];
}

/**
 * Two records of the very same thing prove it once, whatever they were got on (`recordProofs`). What
 * somebody says is told apart by what it says: one event can give them several things to tell.
 */
const proofAtom = (b: BakedCase, p: Pooled): string => `proof ${p.hidden.improper ? "improper " : ""}${contentOf(p.view, isTestimony(b, p) ? p.hidden : { ...p.hidden, supports: [] })}`;

const isTestimony = (b: BakedCase, p: Pooled): boolean => evidenceSpec(b.vocabulary, p.view.category, p.view.subtype)?.testimony === true;

export class Routes {
  private readonly ids = new Map<string, number>();
  private readonly needs: INeed[][] = [];
  private readonly offers: Offer[] = [];
  private readonly interned = new Map<Need, INeed>();
  /** Fact → what shows it by itself, as atoms. */
  private readonly showing = new Map<string, Set<string>>();
  /** Fact → kind of record → what only points to it. */
  private readonly pointing = new Map<string, Map<string, Set<string>>>();
  /** Fact → the records whose events establish it, whether they show it or only point to it. */
  private readonly about = new Map<string, Set<string>>();
  private readonly testimony = new Set<string>();

  constructor(
    private readonly b: BakedCase,
    private readonly survey: Survey,
  ) {
    for (const p of survey.records.values()) {
      const a = proofAtom(b, p);
      if (isTestimony(b, p)) this.testimony.add(a);
      for (const f of p.shows) {
        add(this.about, f, a);
        if (!p.points.includes(f)) add(this.showing, f, a);
      }
      for (const f of p.points) this.pointsTo(f, p.view.category, a);
    }
    for (const m of survey.moves) {
      this.needs.push(m.needs.map((n) => this.intern(n)));
      for (const g of m.gains) {
        const offer = { move: m.id, at: g.at, needs: g.needs.map((a) => this.id(a)), real: g.atom };
        this.offers.push({ ...offer, atom: this.id(g.atom), index: this.offers.length });
        const p = survey.records.get(g.atom);
        if (p) this.offers.push({ ...offer, atom: this.id(proofAtom(b, p)), index: this.offers.length });
        if (!g.atom.startsWith("empty ")) continue;
        const [, fact, i] = g.atom.split(" ");
        const absence = b.facts.get(fact as FactId)!.absences[Number(i)]!;
        add(this.about, fact!, g.atom);
        if (absence.pointsOnly) this.pointsTo(fact!, b.actions.get(absence.action)!.subsystem, g.atom);
        else add(this.showing, fact!, g.atom);
      }
    }
  }

  private pointsTo(fact: string, kind: string, a: string): void {
    const kinds = this.pointing.get(fact) ?? new Map<string, Set<string>>();
    this.pointing.set(fact, kinds);
    add(kinds, kind, a);
  }

  private id(a: string): number {
    const had = this.ids.get(a);
    if (had !== undefined) return had;
    this.ids.set(a, this.ids.size);
    return this.ids.size - 1;
  }

  private intern(n: Need): INeed {
    const had = this.interned.get(n);
    if (had) return had;
    const made = { n: n.n, any: n.any.map((way) => way.map((a) => this.id(a))) };
    this.interned.set(n, made);
    return made;
  }

  /**
   * A lead with those that are the same one put another way: the same kind of search, for a part of the
   * name or a plate half read, that turns up one of the same records.
   */
  variants(lead: string): ReadonlySet<string> {
    const found = new Set([lead]);
    const typed = this.survey.moves.filter((m) => m.how.kind === "act" && m.how.about !== undefined && m.lead !== undefined);
    const brings = (m: Move) => m.gains.filter((g) => this.survey.records.get(g.atom)?.shows.length || this.survey.records.get(g.atom)?.points.length).map((g) => g.atom);
    const mine = typed.filter((m) => m.lead === lead);
    const records = new Set(mine.flatMap(brings));
    for (const m of typed) if (actionOf(m) === actionOf(mine[0]) && brings(m).some((a) => records.has(a))) found.add(m.lead!);
    return found;
  }

  // ---------- What to aim for ----------

  /** The ways to state a fact, or undefined if the report has no words for it. */
  statements(fact: FactId): Statement[] {
    return statementsOf(this.b, fact);
  }

  /**
   * What it takes to prove a fact: enough records for a finding, or one that shows it if no finding can
   * state it. Each fact takes a record that shows it, or pointers of enough kinds, so each choice of
   * kinds is a way of its own.
   */
  proving(fact: FactId, improper = false): (readonly Need[])[] {
    const ok = (atoms: Iterable<string> | undefined) => [...(atoms ?? [])].filter((a) => improper || !a.startsWith("proof improper "));
    const ways = this.statements(fact).flatMap((s): Need[][] => {
      const pointers = (f: FactId) => [...(this.pointing.get(f) ?? new Map<string, Set<string>>()).values()].map(ok).filter((x) => x.length > 0);
      const all = new Set(s.facts.flatMap((f) => [...ok(this.showing.get(f)), ...pointers(f).flat()]));
      const common = [
        ...s.names.map((x) => ({ n: 1, any: [[atom.known(x)]] })),
        { n: s.sentence.records, any: [...all].map((a) => [a]) },
        ...(s.sentence.testimonyAlone ? [] : [oneOf([...all].filter((a) => !this.testimony.has(a)))]),
      ];
      const each = s.facts.map((f): Need[][] => [[oneOf(ok(this.showing.get(f)))], ...pickSome(pointers(f), s.sentence.pointerKinds).map((kinds) => kinds.map(oneOf))]);
      return each.reduce<Need[][]>((acc, part) => acc.flatMap((a) => part.map((x) => [...a, ...x])), [common]);
    });
    return ways.length > 0 ? ways : [[oneOf(ok(this.showing.get(fact)))]];
  }

  /** One record of something that establishes any of these facts, unless it says no more than `except`'s own word. */
  showingFact(facts: readonly FactId[], except?: CharId): Need[] {
    const own = new Set([...this.survey.records.values()].filter((p) => except !== undefined && p.view.source === except).map((p) => proofAtom(this.b, p)));
    return [oneOf([...new Set(facts.flatMap((f) => [...(this.about.get(f) ?? [])]))].filter((a) => !own.has(a) && !a.startsWith("proof improper ")))];
  }

  /** What an ending asks for, as far as it is something to get. The rest (when, and how things stand) is for the replay to see. */
  asking(c: Condition): { goal: Goal; facts: FactId[] } {
    const one = (a: string): { goal: Goal; facts: FactId[] } => ({ goal: [[[{ n: 1, any: [[a]] }]]], facts: [] });
    if ("all" in c) {
      const parts = c.all.map((x) => this.asking(x));
      return { goal: parts.flatMap((p) => p.goal), facts: parts.flatMap((p) => p.facts) };
    }
    if ("any" in c) {
      // Which one is for the search to choose, so each has to come down to a list of needs.
      const ways = c.any.map((x) => this.asking(x)).flatMap((p) => p.goal.reduce<(readonly Need[])[]>((acc, part) => acc.flatMap((a) => part.map((x) => [...a, ...x])), [[]]));
      return { goal: ways.some((w) => w.length === 0) ? [] : [ways], facts: [] };
    }
    if ("established" in c) return { goal: [this.proving(c.established)], facts: [c.established] };
    if ("hasEvidenceMatching" in c) return { goal: [[[oneOf(this.survey.matching(c))]]], facts: [] };
    if ("personFound" in c) return one(atom.found(typeof c.personFound === "string" ? c.personFound : c.personFound.id));
    if ("visited" in c) return one(atom.visited(c.visited));
    if ("knowsEntity" in c) return one(atom.known(c.knowsEntity));
    if ("inCustody" in c) return one(atom.custody(c.inCustody));
    return { goal: [], facts: [] };
  }

  // ---------- The search ----------

  /** The moves that get all of it earliest without any of `skip`, or undefined if nothing does. */
  plan(goal: Goal, skip: Skip): Plan | undefined {
    const parts = goal.map((ways) => ways.map((needs) => needs.map((n) => this.intern(n))));
    const { cost, best, ready } = this.relax(skip);
    const needCost = (n: INeed) => nthSmallest(n, cost);
    const chosen = parts.map((ways) => ways.map((needs) => ({ needs, cost: Math.max(0, ...needs.map(needCost)) })).sort((a, b) => a.cost - b.cost)[0]);
    const total = Math.max(0, ...chosen.map((c) => c?.cost ?? Infinity));
    if (!Number.isFinite(total)) return undefined;

    const wants = new Map<number, Set<string>>();
    const have = new Set<number>();
    const provide = (a: number): void => {
      if (have.has(a)) return;
      have.add(a);
      const offer = this.offers[best[a]!]!;
      const isNew = !wants.has(offer.move);
      wants.set(offer.move, (wants.get(offer.move) ?? new Set()).add(offer.real));
      offer.needs.forEach(provide);
      if (isNew) for (const n of this.needs[offer.move]!) meet(n, ready[offer.move]!);
    };
    /** Of the ways that are there in time, those that ask for least that isn't there already. */
    const meet = (n: INeed, by: number): void => {
      const ways = n.any.map((way) => ({ way, cost: Math.max(0, ...way.map((a) => cost[a]!)), fresh: way.filter((a) => !have.has(a)).length })).filter((w) => w.cost <= by);
      ways.sort((a, b) => a.fresh - b.fresh || a.cost - b.cost);
      for (const w of ways.slice(0, n.n)) w.way.forEach(provide);
    };
    for (const c of chosen) for (const n of c!.needs) meet(n, total);

    const order = [...wants].sort(([a], [b]) => ready[a]! - ready[b]! || a - b);
    const moves = order.map(([id, w]) => ({ move: this.survey.moves[id]!, wants: w }));
    const leads = new Map(moves.flatMap(({ move: m }) => (m.lead === undefined ? [] : [[m.lead, { label: m.label, obvious: m.obvious }] as const])));
    return { moves: moves.filter((m) => m.move.how.kind !== "arrives"), leads };
  }

  /** When each atom can be had at the earliest, and what brings it. */
  private relax(skip: Skip): { cost: Float64Array; best: Int32Array; ready: Float64Array } {
    const { moves } = this.survey;
    const cost = new Float64Array(this.ids.size).fill(Infinity);
    const best = new Int32Array(this.ids.size).fill(-1);
    const ready = new Float64Array(moves.length).fill(Infinity);
    const left = new Set(moves.filter((m) => !skip(m)).map((m) => m.id));
    const offers = this.offers.filter((o) => left.has(o.move));
    for (let changed = true; changed; ) {
      changed = false;
      const round = new Map<INeed, number>();
      const costOf = (n: INeed) => {
        const had = round.get(n) ?? nthSmallest(n, cost);
        round.set(n, had);
        return had;
      };
      for (const id of left) ready[id] = Math.max(0, ...this.needs[id]!.map(costOf));
      for (let i = 0; i < offers.length; i++) {
        const o = offers[i]!;
        const m = moves[o.move]!;
        // Every move counts for something, or two that need each other could hold each other up.
        const at = Math.max(ready[o.move]!, o.at, ...o.needs.map((a) => cost[a]!)) + m.minutes + m.wait + 1;
        if (at < cost[o.atom]!) {
          cost[o.atom] = at;
          best[o.atom] = o.index;
          changed = true;
        }
      }
    }
    return { cost, best, ready };
  }
}

const actionOf = (m: Move | undefined) => (m?.how.kind === "act" ? m.how.action : undefined);

/** When the n-th of these can be had, or never. */
function nthSmallest(n: INeed, cost: Float64Array): number {
  if (n.n <= 0) return 0;
  const costs: number[] = [];
  for (const way of n.any) {
    let c = 0;
    for (const a of way) c = Math.max(c, cost[a]!);
    if (c < Infinity) costs.push(c);
  }
  if (costs.length < n.n) return Infinity;
  if (n.n === 1) return costs.reduce((a, b) => Math.min(a, b));
  return costs.sort((a, b) => a - b)[n.n - 1]!;
}

const oneOf = (atoms: readonly string[]): Need => ({ n: 1, any: atoms.map((a) => [a]) });

const add = (m: Map<string, Set<string>>, k: string, v: string) => void m.set(k, (m.get(k) ?? new Set()).add(v));

/** Every choice of `n` of these. */
const pickSome = <T>(list: readonly T[], n: number): T[][] => (n === 0 ? [[]] : list.flatMap((x, i) => pickSome(list.slice(i + 1), n - 1).map((rest) => [x, ...rest])));

/** Every sentence the report can state this fact with, filled in right. */
export function statementsOf(b: BakedCase, fact: FactId): Statement[] {
  const sentences = b.worldRules.assessment?.sentences ?? [];
  const out: Statement[] = [];
  for (const c of b.facts.get(fact)!.claims) {
    const sentence = sentences.find((s) => s.id === c.sentence)!;
    const answers = Object.fromEntries(sentence.blanks.map((x) => [x.key, rightAnswer(x.type, c.answers[x.key]!)]));
    out.push({ sentence, facts: [fact], answers, names: sentence.blanks.flatMap((x) => (x.type === "entity" ? (answers[x.key] as string[]) : [])) });
  }
  const accusation = sentences.find(isAccusation);
  for (const ch of accusation ? b.characters.values() : []) {
    for (const c of ch.charges ?? []) {
      if (!c.facts.includes(fact)) continue;
      const answers = Object.fromEntries(accusation!.blanks.map((x) => [x.key, x.type === "offense" ? c.charge : [ch.id]]));
      out.push({ sentence: accusation!, facts: c.facts, answers, names: [ch.id] });
    }
  }
  return out;
}

function rightAnswer(type: string, right: Accepted): Answer {
  if (Array.isArray(right)) return (type === "entity" ? [right[0]!] : right[0]!) as Answer;
  return "at" in right ? right.at : right.from;
}
