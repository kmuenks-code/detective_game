import { isEnough, proofsOf, type Proof } from "../../engine/assessment/grade";
import type { FindingInput } from "../../engine/model/finding";
import type { CharId, EvId, FactId } from "../../engine/model/ids";
import type { ActCommand, Command } from "../../engine/runtime/commands";
import { openInterview } from "../../engine/runtime/conversation";
import { startGame, step, type GameState, type Runtime, type StepResult } from "../../engine/runtime/game";
import { citedSupport, groundsAmong } from "../../engine/runtime/legal";
import { Sim } from "../../engine/runtime/sim";
import { Atoms, holds, type ActMove, type Move, type TalkMove } from "./moves";
import { statementsOf, type Plan } from "./routes";

/**
 * Plays a plan in the real game, from the start and with the clock running: places close, people go
 * home, records are overwritten, and whoever has something to hide reacts. Only what works here counts
 * as a route.
 */

/** When somebody is out or a place is closed, it is tried again this much later. */
const TRY_AGAIN = 60;
/** How often a move is made again if it didn't bring what it should have. */
const TRIES = 3;
/** How long a move may be impossible before it is given up. */
const PATIENCE = 1440;

export interface Replay {
  state: GameState;
  commands: Command[];
  /** When what was wanted was there. Undefined: it never was. */
  at: number | undefined;
  /** The moves that couldn't be made, or didn't bring what they should have. */
  failed: Move[];
}

/** What has to be there for a replay to have worked. */
export type Done = (sim: Sim, have: (a: string) => boolean) => boolean;

interface Task {
  move: Move;
  wants: ReadonlySet<string>;
  /** Not before this: what it is to show hasn't happened yet. */
  from: number;
  tries: number;
  blockedSince?: number | undefined;
  /** Its number in the action log while the results are on their way. */
  waiting?: number | undefined;
}

/** A game at its start, with every counter as high as it goes if `tense`. */
export function opening(rt: Runtime, tense: boolean): GameState {
  const state = startGame(rt);
  if (!tense) return state;
  const counters = Object.fromEntries(rt.baked.manifest.counters.map((c) => [c.id, c.max ?? c.initial]));
  return { ...state, world: { ...state.world, counters } };
}

export function replay(rt: Runtime, plan: Plan, done: Done, start: GameState): Replay {
  return new Player(rt, plan, done, start).play();
}

class Player {
  private readonly commands: Command[] = [];
  private readonly atoms = new Atoms();
  /** Everything there ever was: where something is can change again. */
  private readonly ever = new Set<string>();
  private readonly failed: Move[] = [];
  private tasks: Task[];
  private sim: Sim;

  constructor(
    private readonly rt: Runtime,
    plan: Plan,
    private readonly done: Done,
    private state: GameState,
  ) {
    this.tasks = plan.moves.map(({ move, wants }) => ({ move, wants, from: Math.max(0, ...move.gains.filter((g) => wants.has(g.atom)).map((g) => g.at)), tries: 0 }));
    this.sim = this.look();
  }

  private look(): Sim {
    this.sim = new Sim(this.rt.baked, this.state, this.rt.resolvers);
    this.atoms.update(this.sim);
    for (const a of this.atoms.all) this.ever.add(a);
    return this.sim;
  }

  private readonly have = (a: string): boolean => this.atoms.all.has(a);

  private send(command: Command): StepResult {
    const r = step(this.rt, this.state, command);
    if (r.ok) {
      this.commands.push(command);
      this.state = r.state;
      this.look();
    }
    return r;
  }

  play(): Replay {
    const finish = (at: number | undefined): Replay => ({ state: this.state, commands: this.commands, at, failed: this.failed });
    for (;;) {
      if (this.done(this.sim, this.have)) return finish(this.state.player.clock);
      if (this.state.player.ended) {
        this.failed.push(...this.tasks.map((t) => t.move));
        return finish(undefined);
      }
      this.settle();
      const task = this.next();
      if (task) this.make(task);
      else if (!this.wait()) {
        // Whatever is left hangs on something that failed, or can't be done at all.
        if (this.failed.length === 0) this.failed.push(...this.tasks.map((t) => t.move));
        return finish(undefined);
      }
    }
  }

  private giveUp(t: Task): void {
    this.failed.push(t.move);
    this.tasks = this.tasks.filter((x) => x !== t);
  }

  /** Looks at what has come in: what is done, what has to be tried again, and what can't be. */
  private settle(): void {
    const { clock, pendingRequests } = this.state.player;
    for (const t of [...this.tasks]) {
      if (t.waiting !== undefined && pendingRequests.some((p) => p.seq === t.waiting)) continue;
      if ([...t.wants].every((a) => this.ever.has(a))) this.tasks = this.tasks.filter((x) => x !== t);
      else if (t.waiting !== undefined) this.missed(t);
      else if (t.blockedSince !== undefined && clock - t.blockedSince > PATIENCE) this.giveUp(t);
    }
  }

  private missed(t: Task): void {
    t.waiting = undefined;
    if (++t.tries >= TRIES) this.giveUp(t);
    else t.from = this.state.player.clock + TRY_AGAIN;
  }

  private ready(t: Task): boolean {
    return t.waiting === undefined && t.from <= this.state.player.clock && t.move.needs.every((n) => holds(this.have, n)) && this.cited(t.move) !== undefined;
  }

  /** What to do now: first what takes time to come back, then talking to people, then going places. */
  private next(): Task | undefined {
    const rank = (t: Task): number => {
      if (t.move.how.kind === "talk") return 1;
      const a = t.move.how.kind === "act" ? this.rt.baked.actions.get(t.move.how.action)! : undefined;
      return a?.onSite ? 2 : 0;
    };
    const ready = this.tasks.filter((t) => this.ready(t)).sort((a, b) => rank(a) - rank(b));
    for (const t of ready) {
      const errors = this.sim.check(this.commandFor(t.move));
      if (errors.length === 0) return t;
      t.blockedSince ??= this.state.player.clock;
      t.from = this.state.player.clock + TRY_AGAIN;
    }
    return undefined;
  }

  /** Lets time pass until something could be done. False if nothing ever will be. */
  private wait(): boolean {
    const { clock, pendingRequests } = this.state.player;
    const open = this.tasks.filter((t) => t.waiting === undefined && t.from > clock && t.move.needs.every((n) => holds(this.have, n)));
    const until = Math.min(...pendingRequests.map((p) => p.readyAt), ...open.map((t) => t.from));
    return Number.isFinite(until) && this.send({ type: "wait", minutes: Math.max(1, until - clock) }).ok;
  }

  // ---------- Doing it ----------

  private make(t: Task): void {
    t.blockedSince = undefined;
    if (t.move.how.kind === "talk") return this.talk(t.move.how.who);
    const seq = this.state.player.log.length;
    const r = this.send(this.commandFor(t.move));
    if (!r.ok) this.missed(t);
    else t.waiting = seq;
  }

  /** Records to cite: those that count here, one that shows what the person did first if it is for an arrest. */
  private cited(m: Move): EvId[] | undefined {
    if (m.how.kind !== "act" || !m.how.cite) return [];
    const { b } = this.sim;
    const a = b.actions.get(m.how.action)!;
    const all = groundsAmong(this.sim, a, b.entities.get(m.how.target!)!, Object.keys(this.state.player.evidence) as EvId[]);
    let first: EvId[] = [];
    if (a.authorization!.needsCharge) {
      const did = new Set<string>(b.characters.get(m.how.target! as string as CharId)?.charges?.flatMap((c) => c.facts));
      first = citedSupport(this.sim, all).filter((x) => !x.improper && x.supports.some((f) => did.has(f))).map((x) => x.id).slice(0, 1);
      if (first.length === 0) return undefined;
    }
    const cited = [...new Set([...first, ...all])].slice(0, m.how.cite);
    return cited.length < m.how.cite ? undefined : cited;
  }

  private commandFor(m: Move): ActCommand {
    if (m.how.kind === "talk") return { type: "act", action: m.how.action, target: m.how.who, citations: [] };
    const how = m.how as ActMove;
    return {
      type: "act",
      action: how.action,
      ...(how.target ? { target: how.target } : {}),
      ...(how.against ? { against: how.against } : {}),
      ...(how.window ? { window: { from: how.window.from, to: Math.max(how.window.from, Math.min(how.window.to, this.state.player.clock)) } } : {}),
      ...(how.query ? { query: how.query } : {}),
      ...(how.authorization ? { authorization: how.authorization } : {}),
      ...(how.consentFrom ? { consentFrom: how.consentFrom } : {}),
      citations: this.cited(m) ?? [],
    };
  }

  /** One interview, with everything there is to ask this person by now: what upsets them last. */
  private talk(who: CharId): void {
    const mine = this.tasks.filter((t) => t.move.how.kind === "talk" && t.move.how.who === who && this.ready(t));
    const weight = (t: Task) => {
      const how = t.move.how as TalkMove;
      return (how.show.length > 0 ? 2 : 0) + (how.ask?.press ? 1 : 0);
    };
    mine.sort((a, b) => weight(a) - weight(b));
    this.send(this.commandFor(mine[0]!.move));
    const shown = new Set<string>();
    for (const t of mine) {
      const { show, ask } = t.move.how as TalkMove;
      if (!openInterview(this.sim)) break;
      for (const need of show) {
        const way = need.any.filter((w) => w.every(this.have)).sort((a, b) => a.filter((x) => !shown.has(x)).length - b.filter((x) => !shown.has(x)).length)[0] ?? [];
        for (const a of way) {
          const id = this.atoms.records.get(a);
          if (!id || shown.has(a) || !openInterview(this.sim)) continue;
          shown.add(a);
          this.send({ type: "interview_present", evidence: id });
        }
      }
      if (ask && openInterview(this.sim) && ![...t.wants].every((a) => this.ever.has(a))) this.send({ type: "interview_ask", ...ask });
    }
    if (openInterview(this.sim)) this.send({ type: "interview_end" });
    for (const t of mine) if (![...t.wants].every((a) => this.ever.has(a))) this.missed(t);
  }
}

// ---------- The report ----------

/** A finding that states this fact and proves it with what the player holds, or undefined. */
export function findingFor(sim: Sim, fact: FactId): FindingInput | undefined {
  const { player } = sim.s;
  const known = new Set<string>(player.knownEntities);
  const max = sim.b.worldRules.assessment!.maxCitations;
  for (const s of statementsOf(sim.b, fact)) {
    if (!s.names.every((x) => known.has(x))) continue;
    const proofs: (Proof & { evidence?: EvId; check?: number })[] = [
      ...(Object.keys(player.evidence) as EvId[]).flatMap((id) => proofsOf(sim, [id], [], s.facts).map((p) => ({ ...p, evidence: id }))),
      ...player.log.flatMap((e) => proofsOf(sim, [], [e.seq], s.facts).map((p) => ({ ...p, check: e.seq }))),
    ].filter((p) => !p.improper);
    // For each thing it has to show, one record that does or one of each kind that points to it, then one
    // that isn't only somebody's word, then as many as it takes.
    const picked = new Set(
      s.facts.flatMap((f) => {
        const one = proofs.find((p) => p.shows.includes(f));
        if (one) return [one];
        const kinds = new Map(proofs.filter((p) => p.points.includes(f)).map((p) => [p.kind, p]));
        return [...kinds.values()].slice(0, s.sentence.pointerKinds);
      }),
    );
    const solid = proofs.find((p) => !p.testimony);
    if (solid && ![...picked].some((p) => !p.testimony)) picked.add(solid);
    const asFinding = () => ({ evidence: [...picked].flatMap((p) => p.evidence ?? []), checks: [...picked].flatMap((p) => p.check ?? []) });
    const enough = () => {
      const { evidence, checks } = asFinding();
      return evidence.length + checks.length <= max && isEnough(s.sentence, s.facts, proofsOf(sim, evidence, checks, s.facts));
    };
    for (const p of proofs) {
      if (enough() || picked.size >= max) break;
      if (picked.has(p)) continue;
      const before = proofsOf(sim, asFinding().evidence, asFinding().checks, s.facts).length;
      picked.add(p);
      // The same thing got twice proves it once.
      if (proofsOf(sim, asFinding().evidence, asFinding().checks, s.facts).length === before) picked.delete(p);
    }
    if (enough()) return { sentence: s.sentence.id, answers: s.answers, ...asFinding(), inReport: true };
  }
  return undefined;
}

/** Whether the player can prove a fact now: in the report, or with one good record that shows it if it has no words for it. */
export function isProven(sim: Sim, fact: FactId): boolean {
  if (statementsOf(sim.b, fact).length > 0) return findingFor(sim, fact) !== undefined;
  return proofsOf(sim, Object.keys(sim.s.player.evidence) as EvId[], sim.s.player.log.map((e) => e.seq), [fact]).some((p) => !p.improper && p.shows.length > 0);
}

/** Writes down every one of these facts that can be proven, and files the report. */
export function fileReport(rt: Runtime, run: Replay, facts: readonly FactId[]): Replay {
  let { state } = run;
  const commands = [...run.commands];
  const send = (c: Command) => {
    const r = step(rt, state, c);
    if (!r.ok) throw new Error(`The report was refused: ${r.errors.join("; ")}`);
    state = r.state;
    commands.push(c);
  };
  const said = new Set<string>();
  for (const f of facts) {
    const finding = findingFor(new Sim(rt.baked, state, rt.resolvers), f);
    if (!finding || said.has(JSON.stringify([finding.sentence, finding.answers])) || said.size >= rt.baked.worldRules.assessment!.maxFindings) continue;
    said.add(JSON.stringify([finding.sentence, finding.answers]));
    send({ type: "finding_add", finding: finding as never });
  }
  if (said.size > 0) send({ type: "file_report" });
  return { ...run, state, commands };
}

