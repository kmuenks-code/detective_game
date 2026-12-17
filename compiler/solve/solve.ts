import type { BakedCase } from "../../engine/bake/bake";
import type { Condition } from "../../engine/model/condition";
import { REPORT_OPERATORS } from "../../engine/model/condition";
import type { CharId, EvId, FactId } from "../../engine/model/ids";
import type { OutcomeDef } from "../../engine/model/outcome";
import type { Command } from "../../engine/runtime/commands";
import { assessmentOf, makeRuntime, type GameState, type Runtime } from "../../engine/runtime/game";
import { citedSupport } from "../../engine/runtime/legal";
import type { Sim } from "../../engine/runtime/sim";
import { TIP_CALL } from "../../engine/subsystems/tips.vocab";
import { atom, labelOf, type Move } from "./moves";
import { fileReport, isProven, opening, replay, type Done, type Replay } from "./replay";
import { Routes, type Goal, type Plan, type Skip } from "./routes";
import { survey, type Survey } from "./survey";

/**
 * The solvability checks (DESIGN §10): whether the case can be solved, in time, lawfully, and without
 * everything hanging on one lead; and whether every lie, mistake, false tip and red herring can be
 * seen through. Every route in the result was played from the start in the real game.
 */

export type CheckName = "two_ways" | "lawful" | "best_ending" | "red_herring" | "lie" | "mistake" | "false_tip" | "absence" | "pointer";

export interface Problem {
  severity: "error" | "warning";
  check: CheckName;
  /** The fact, person or tip it is about. */
  about: string;
  message: string;
}

export interface Route {
  /** The requests, searches and interviews it takes, in order. */
  leads: string[];
  /** When it was proven, in minutes after T0. */
  at: number;
  commands: Command[];
  state: GameState;
}

export interface FactRoutes {
  fact: FactId;
  importance: string;
  routes: Route[];
  /** Leads without which it can't be proven. */
  hangsOn: string[];
}

export interface BestRun {
  commands: Command[];
  state: GameState;
  /** When everything for it was there. */
  at: number;
  leads: string[];
  /** Critical facts the report proves, of how many. */
  proven: number;
}

export interface Solution {
  ok: boolean;
  problems: Problem[];
  facts: FactRoutes[];
  /** The best ending with the counters as they start, and with each as high as it goes. */
  best: { calm?: BestRun | undefined; tense?: BestRun | undefined };
  /** Everything the survey turned up. */
  survey: Survey;
  replays: number;
}

/** How many plans are tried for one goal. Each time one fails, what failed in it is left out of the next. */
const ATTEMPTS = 8;

interface Success {
  plan: Plan;
  run: Replay;
}

export function solveCase(b: BakedCase, say: (line: string) => void = () => undefined): Solution {
  return new Solver(b, say).solve();
}

class Solver {
  private readonly rt: Runtime;
  private readonly problems: Problem[] = [];
  private readonly facts: FactRoutes[] = [];
  private readonly memo = new Map<string, Replay>();
  private readonly goal: OutcomeDef | undefined;
  private routes!: Routes;

  constructor(
    private readonly b: BakedCase,
    private readonly say: (line: string) => void,
  ) {
    this.rt = makeRuntime(b);
    this.goal = b.outcomes.find((o) => o.goal);
  }

  solve(): Solution {
    this.say("Trying everything a player could do...");
    const s = survey(this.rt, this.goal ? arrests(this.goal.trigger) : new Set());
    this.routes = new Routes(this.b, s);

    const facts = this.goal ? this.routes.asking(this.goal.trigger).facts : [];
    const critical = [...this.b.facts.values()].filter((f) => f.truth && (f.importance === "critical" || facts.includes(f.id))).map((f) => f.id);
    const supporting = [...this.b.facts.values()].filter((f) => f.truth && f.importance === "supporting" && !critical.includes(f.id)).map((f) => f.id);
    for (const f of critical) this.checkFact(f, "error");
    for (const f of supporting) this.checkFact(f, "warning");
    const best = this.checkEnding(critical);
    this.checkRedHerrings();
    this.checkFalsehoods();
    this.checkAbsences();
    this.checkPointers(s);
    return { ok: !this.problems.some((p) => p.severity === "error"), problems: this.problems, facts: this.facts, best, survey: s, replays: this.memo.size };
  }

  private problem(severity: Problem["severity"], check: CheckName, about: string, message: string): void {
    this.problems.push({ severity, check, about, message });
  }

  // ---------- Plans that work ----------

  /** A plan for this that works when played, or undefined. `name` tells apart what it is played for. */
  private attempt(name: string, goal: Goal, done: Done, skip: Skip = () => false, tense = false): Success | undefined {
    const dead = new Set<Move>();
    for (let i = 0; i < ATTEMPTS; i++) {
      const plan = this.routes.plan(goal, (m) => m.improper || dead.has(m) || skip(m));
      if (!plan) return undefined;
      const key = `${name} ${String(tense)} ${plan.moves.map((m) => `${m.move.id}:${[...m.wants].join()}`).join(" ")}`;
      const run = this.memo.get(key) ?? replay(this.rt, plan, done, opening(this.rt, tense));
      this.memo.set(key, run);
      if (run.at !== undefined) return { plan, run };
      // One that hangs on an earlier one isn't to blame for it.
      const before = dead.size;
      for (const m of run.failed) dead.add(m);
      if (dead.size === before) return undefined;
    }
    return undefined;
  }

  private asRoute({ plan, run }: Success): Route {
    return { leads: [...plan.leads.values()].map((l) => l.label), at: run.at!, commands: run.commands, state: run.state };
  }

  // ---------- The checks ----------

  private checkFact(fact: FactId, severity: Problem["severity"]): void {
    this.say(`Routes to ${fact}`);
    const { importance } = this.b.facts.get(fact)!;
    const goal: Goal = [this.routes.proving(fact)];
    const done: Done = (sim) => isProven(sim, fact);
    const first = this.attempt(fact, goal, done);
    if (!first) {
      this.facts.push({ fact, importance, routes: [], hangsOn: [] });
      if (this.routes.plan([this.routes.proving(fact, true)], () => false)) this.problem(severity, "lawful", fact, "It can only be proven with records obtained improperly");
      else this.problem(severity, "two_ways", fact, "Nothing the player can do proves it");
      return;
    }
    const found = [first];
    // What every route so far has in common, until each of these can be done without.
    let common = [...first.plan.leads.keys()];
    const without = (leads: readonly string[]): boolean => {
      const same = new Set(leads.flatMap((l) => [...this.routes.variants(l)]));
      const r = this.attempt(fact, goal, done, (m) => m.lead !== undefined && same.has(m.lead));
      if (r) {
        found.push(r);
        common = common.filter((l) => [...this.routes.variants(l)].some((x) => r.plan.leads.has(x)));
      }
      return r !== undefined;
    };
    const hangsOn: string[] = [];
    if (!without(common)) {
      for (const lead of [...common]) if (common.includes(lead) && !without([lead])) hangsOn.push(lead);
    }
    const { leads } = first.plan;
    this.facts.push({ fact, importance, routes: found.map((r) => this.asRoute(r)), hangsOn: hangsOn.map((l) => leads.get(l)!.label) });
    for (const l of hangsOn) {
      const { label, obvious } = leads.get(l)!;
      if (obvious) this.problem("warning", "two_ways", fact, `It can't be proven without going to a place known from the start (${label})`);
      else this.problem(severity, "two_ways", fact, `It can't be proven without this one lead: ${label}`);
    }
  }

  private checkEnding(critical: readonly FactId[]): Solution["best"] {
    const { goal } = this;
    if (!goal) {
      this.problem("error", "best_ending", this.b.manifest.id, 'No outcome is marked as the best ending: add "goal": true to it');
      return {};
    }
    const asked = this.routes.asking(goal.trigger);
    const all = critical.filter((f) => this.facts.some((x) => x.fact === f && x.routes.length > 0));
    const run = (tense: boolean): BestRun | undefined => {
      this.say(`The best ending${tense ? ", with every counter at its highest" : ""}`);
      // First with everything that matters in the report, then with no more than the ending asks for.
      for (const facts of [all, asked.facts]) {
        const proving = facts.filter((f) => !asked.facts.includes(f)).map((f) => this.routes.proving(f));
        const done: Done = (sim) => (sim.s.player.ended ? sim.s.player.ended.outcome === goal.id : met(sim, goal.trigger) && facts.every((f) => isProven(sim, f)));
        const tryIt = (parts: Goal, skip?: Skip): BestRun | undefined => {
          const r = this.attempt(`ending ${facts.length}`, parts, done, skip, tense);
          if (!r) return undefined;
          const filed = fileReport(this.rt, r.run, facts);
          if (filed.state.player.ended?.outcome !== goal.id) return undefined;
          const established = new Set(assessmentOf(this.rt, filed.state)?.established);
          return { commands: filed.commands, state: filed.state, at: r.run.at!, leads: this.asRoute(r).leads, proven: critical.filter((f) => established.has(f)).length };
        };
        // What the ending leaves open (found here or there) may matter for how the game goes, so each is tried.
        const ways = [asked.goal, ...choices(asked.goal)].map((g): Goal => [...g, ...proving]);
        for (const parts of ways) {
          const r = tryIt(parts);
          if (r) return r;
        }
        for (const lead of this.routes.plan(ways[0]!, (m) => m.improper)?.leads.keys() ?? []) {
          const r = tryIt(ways[0]!, (m) => m.lead === lead);
          if (r) return r;
        }
      }
      return undefined;
    };
    const best = { calm: run(false), tense: run(true) };
    if (!best.calm) this.problem("error", "best_ending", goal.id, "No run reaches it");
    else if (!best.tense) this.problem("error", "best_ending", goal.id, "No run reaches it when every counter starts at its highest: one bad move early on can make it impossible");
    return best;
  }

  private checkRedHerrings(): void {
    const clears = new Set(this.b.worldRules.assessment?.sentences.filter((s) => s.clears).map((s) => s.id));
    for (const ch of [...this.b.characters.values()].filter((c) => c.caseRole === "red_herring")) {
      const facts = [...this.b.facts.values()].filter((f) => f.truth && f.claims.some((c) => clears.has(c.sentence) && Object.values(c.answers).some((a) => Array.isArray(a) && a.includes(ch.id))));
      const goal: Goal = [facts.flatMap((f) => this.routes.proving(f.id))];
      if (facts.length === 0) this.problem("error", "red_herring", ch.id, "No fact clears them: nothing in the report can say they had no part in it");
      else if (!this.attempt(`clears ${ch.id}`, goal, (sim) => facts.some((f) => isProven(sim, f.id)))) this.problem("error", "red_herring", ch.id, "Nothing the player can do clears them");
    }
  }

  private checkFalsehoods(): void {
    /** Whether the player can get a record that shows one of these, from somebody or something else. */
    const exposes = (facts: readonly FactId[], except?: CharId): boolean => {
      const done: Done = (sim) => {
        const { evidence } = sim.s.player;
        return citedSupport(sim, Object.keys(evidence) as EvId[]).some((x) => !x.improper && evidence[x.id]!.item.source !== except && x.supports.some((f) => facts.includes(f)));
      };
      return facts.length > 0 && this.attempt(`shows ${facts.join()} but ${except ?? ""}`, [[this.routes.showingFact(facts, except)]], done) !== undefined;
    };
    for (const ch of this.b.characters.values()) {
      for (const k of ch.knowledge) {
        const { lieWith } = k.disclosure;
        if (lieWith && !exposes(this.b.facts.get(lieWith)!.refutedBy ?? [k.factId], ch.id)) this.problem("error", "lie", ch.id, `Nothing but their own word exposes their lie (${lieWith})`);
        if (k.belief !== "distorted") continue;
        // Anything else about what they saw sets it right, not only a record of the very same fact.
        const around = [...new Set([k.factId, ...this.b.events.filter((e) => e.facts.includes(k.factId)).flatMap((e) => e.facts)])].filter((f) => this.b.facts.get(f)!.truth);
        if (!exposes(around, ch.id)) this.problem("error", "mistake", ch.id, `Nothing but their own word shows what they get wrong (${k.factId})`);
      }
    }
    const later = [...this.b.behaviorRules, ...this.b.schedule].flatMap((r) => r.effects.flatMap((x) => (x.type === "appendEvents" ? x.events : [])));
    for (const e of [...this.b.events, ...later].filter((x) => x.type === TIP_CALL)) {
      for (const f of e.conveys.map((id) => this.b.facts.get(id)!).filter((x) => !x.truth)) {
        if (!f.refutedBy) this.problem("error", "false_tip", e.id, `Nothing says what exposes it: add "refutedBy" to ${f.id}`);
        else if (!exposes(f.refutedBy)) this.problem("error", "false_tip", e.id, `Nothing the player can get shows that it is false (${f.id})`);
      }
    }
  }

  private checkAbsences(): void {
    for (const f of this.b.facts.values()) {
      f.absences.forEach((a, i) => {
        const empty = atom.empty(f.id, i);
        const label = `${this.b.actions.get(a.action)!.label}${a.target ? `: ${labelOf(this.b, a.target)}` : ""}`;
        if (!this.attempt(empty, [[[{ n: 1, any: [[empty]] }]]], (_sim, have) => have(empty))) this.problem("error", "absence", f.id, `This check is meant to find nothing, and never comes back that way: ${label}`);
      });
    }
  }

  private checkPointers(s: Survey): void {
    for (const f of this.b.facts.values()) {
      f.pointers.forEach((m, i) => {
        if (s.matching({ hasEvidenceMatching: m }).length === 0) this.problem("warning", "pointer", f.id, `No record the player can get matches pointers[${i}]: ${JSON.stringify(m)}`);
      });
    }
  }
}

/** The same goal with one of the alternatives picked, for each part that has some. */
const choices = (goal: Goal): Goal[] => goal.flatMap((part, i) => (part.length > 1 ? part.map((way) => goal.map((p, j) => (j === i ? [way] : p))) : []));

/** Whom the ending wants to see arrested. */
function arrests(c: Condition): Set<string> {
  if ("all" in c) return new Set(c.all.flatMap((x) => [...arrests(x)]));
  if ("any" in c) return new Set(c.any.flatMap((x) => [...arrests(x)]));
  return new Set("inCustody" in c ? [c.inCustody] : []);
}

/** Whether an ending would be reached if the report were filed now with everything that can be proven. */
function met(sim: Sim, c: Condition): boolean {
  if ("all" in c) return c.all.every((x) => met(sim, x));
  if ("any" in c) return c.any.some((x) => met(sim, x));
  if ("established" in c) return isProven(sim, c.established);
  return Object.keys(c).some((op) => REPORT_OPERATORS.has(op)) || sim.holds(c);
}
