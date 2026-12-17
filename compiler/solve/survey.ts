import { pointsTo } from "../../engine/assessment/grade";
import { appealsIn } from "../../engine/generators/tip-line";
import type { ActionDef } from "../../engine/model/action";
import type { Character } from "../../engine/model/character";
import type { Condition } from "../../engine/model/condition";
import type { EvidenceHidden, EvidenceView } from "../../engine/model/evidence";
import { isGeneratedId, parseId, type CharId, type EntityId, type EvId, type FactId, type LocId, type TopicId } from "../../engine/model/ids";
import type { Authority, QueryValues, TimeWindow } from "../../engine/model/state";
import { checkInterview, converse, isInterview } from "../../engine/runtime/conversation";
import { availableActions, startGame, step, type ActionOffer, type GameState, type Runtime } from "../../engine/runtime/game";
import { reaches } from "../../engine/runtime/interview";
import type { ActCommand } from "../../engine/runtime/commands";
import { knownContext } from "../../engine/runtime/known";
import { groundsAmong, tiedTo } from "../../engine/runtime/legal";
import { namedEntities, Sim } from "../../engine/runtime/sim";
import type { ResolverOutput } from "../../engine/runtime/resolvers";
import { plateMatches, platePattern } from "../../engine/subsystems/common";
import { INTERVIEW_RESOLVER } from "../../engine/subsystems/interviews";
import { evidenceSpec, SUBSYSTEMS } from "../../engine/subsystems/registry";
import type { QueryField } from "../../engine/subsystems/types";
import type { IdentifierFormat } from "../../engine/subsystems/vocab-types";
import { atom, emptyChecks, isVisit, leadOf, recordAtom, type ActMove, type Gain, type Move, type Need, type TalkMove } from "./moves";

/**
 * The survey: everything a player could do and what it brings. From several moments, with the world
 * left to itself until then, each useful action is tried in a copy of the world on whatever the
 * player could know by then. What it brings in is pooled, and the round starts again until nothing
 * new turns up. Time costs are ignored: the replay (replay.ts) is what proves that a route works.
 *
 * It leaves out what can't help: background people and things nobody wrote, and questions that reach
 * nothing. What it misses can only cause a false alarm, never a false pass.
 */

/** The world is looked at this often, in minutes. */
const EVERY = 720;
/** Records are asked for this far back; further only where the story goes further back. */
const RECENT = 45 * 1440;
/** Around an event of the story, when the whole time is too much to ask for. */
const NARROW = 10;
/** Records that name the same people and things are all the same to a court: this many are enough. */
const ALIKE = 3;
/** How long an appeal is given to bring in tips. */
const TIPS_WAIT = 1440;
/** What the police hold already has action numbers from here on, so a copy's own can be told apart. */
const HELD_BEFORE = 900_000;

export interface Pooled {
  atom: string;
  view: EvidenceView;
  hidden: EvidenceHidden;
  /** The true facts it shows, properly obtained or not. */
  shows: readonly string[];
  /** Of all true facts, those it only points to (`Fact.pointers`), among the above or not. */
  points: readonly string[];
}

export interface Survey {
  moves: Move[];
  /** Record atom → a record like it. */
  records: ReadonlyMap<string, Pooled>;
  /** The records there are that a condition on evidence asks for. */
  matching(c: Condition): string[];
  /** How many things were tried. */
  tried: number;
}

/** `custody`: whose arrest the best ending asks for. Nobody else's brings anything in. */
export function survey(rt: Runtime, custody: ReadonlySet<string> = new Set()): Survey {
  return new Surveyor(rt, custody).run();
}

/** A copy of the world to try something in. It notes what the player learns from it, tips apart. */
class Probe extends Sim {
  readonly learned = new Set<string>();
  readonly tips = new Set<string>();
  private tipping = false;

  override learnOf(ids: readonly EntityId[]): void {
    if (!this.tipping) for (const id of ids) this.learned.add(id);
    super.learnOf(ids);
  }

  override store(out: ResolverOutput, from: string, slug: (i: number) => string, grant: Parameters<Sim["store"]>[3], seq: number | undefined): EvId[] {
    // Only what the tip line hands over belongs to no action.
    this.tipping = seq === undefined;
    const ids = super.store(out, from, slug, grant, seq);
    if (this.tipping) for (const id of ids) this.tips.add(id);
    this.tipping = false;
    return ids;
  }
}

interface Era {
  at: number;
  /** The moment looked at before this one. */
  before: number;
  state: GameState;
}

type Draft = Omit<Move, "id" | "needs"> & { needs: () => Need[]; key: string };

/** A thing and the place it is at. */
type Site = readonly [thing: string, place: string];

interface Asking {
  ask: Omit<NonNullable<TalkMove["ask"]>, "press">;
  /** The facts the question reaches. */
  reaches: string[];
}

const key = (x: unknown) => JSON.stringify(x);
const one = (...atoms: string[]): Need => ({ n: 1, any: [atoms] });
/** One of a list that can still grow: what else would do may only turn up later on. */
const open = (ways: () => Need["any"]): Need => ({
  n: 1,
  get any() {
    return ways();
  },
});

class Surveyor {
  private readonly b;
  /** The same world with no endings: a copy goes on after what would have closed the case. */
  private readonly open: Runtime;
  private readonly drafts: Draft[] = [];
  private readonly atoms = new Set<string>();
  private readonly known = new Set<string>();
  private readonly start = new Set<string>();
  private readonly consents: { from: string; source: string }[] = [];
  private readonly leaves: Authority[] = [];
  /** What the police could hold → whether only by improper means. */
  private readonly held = new Map<string, boolean>();
  private readonly records = new Map<string, Pooled>();
  private readonly order: Pooled[] = [];
  private readonly alike = new Map<string, number>();
  /** What to type into a search → what tells the player of it. */
  private readonly values: Record<IdentifierFormat, Map<string, { whole: string; from: Set<string> }>> = { plate: new Map(), name: new Map(), phone: new Map(), account: new Map() };
  /** Move → what it already gave at an earlier moment. */
  private readonly given = new Map<string, Set<string>>();
  private readonly triedAt = new Map<string, number>();
  /** Person → the facts they have told. */
  private readonly told = new Map<string, Set<string>>();
  /** Tips that come in whatever the player does. */
  private readonly passing = new Set<string>();
  /** Actions that bring in calls from people: another day, others may call. */
  private readonly stirring = new Set<string>();
  private readonly hits = new Map<string, { seen: number; atoms: string[] }>();
  private readonly groundsAt = new Map<string, { records: number; known: number; atoms: string[] }>();
  /** What each court needs to hear, worked out once when the survey is done. */
  private readonly needed = new Map<string, Need[]>();
  private readonly written: ReadonlySet<string>;
  private readonly withPointers: readonly FactId[];
  private readonly earliest: number;
  /** The people and things of the case, and those of its setting it has to do with. */
  private readonly story: ReadonlySet<string>;
  private era!: Era;
  /** The world at this moment as JSON, without anything that is pooled. */
  private lean = "";
  private tried = 0;

  constructor(
    private readonly rt: Runtime,
    private readonly custody: ReadonlySet<string>,
  ) {
    this.b = rt.baked;
    this.open = { baked: { ...rt.baked, outcomes: [] }, resolvers: rt.resolvers };
    this.earliest = Math.min(0, ...this.b.events.filter((e) => e.facts.length > 0).map((e) => e.t)) - 60;
    this.story = storyOf(this.b);
    this.written = writtenNames(this.b, this.story);
    this.withPointers = [...this.b.facts.values()].filter((f) => f.pointers.length > 0).map((f) => f.id);
  }

  run(): Survey {
    const eras = this.eras();
    const { player, world } = eras.at(-1)!.state;
    for (const id of Object.keys(player.evidence) as EvId[]) this.passing.add(recordAtom(player.evidence[id]!.item, world.evidenceProvenance[id]!));
    for (const era of eras) {
      this.era = era;
      const s = era.state;
      this.lean = JSON.stringify({ ...s, world: { ...s.world, interviews: {} }, player: { ...s.player, interviews: [], log: [], consents: [], authorities: [], held: [], knownLocations: {} } });
      this.arrivals();
      for (let before = -1; before !== this.atoms.size; ) {
        before = this.atoms.size;
        this.actions();
        this.talks();
      }
    }
    // What turned up after a condition was last looked at.
    for (const k of this.hits.keys()) this.meet(JSON.parse(k) as Condition);
    const moves = this.drafts.map(({ key: _key, needs, ...m }, id): Move => ({ ...m, id, needs: needs().map((n) => this.settled(n)), how: m.how.kind === "talk" ? { ...m.how, show: m.how.show.map((n) => this.settled(n)) } : m.how }));
    return { moves, records: this.records, matching: (c) => (this.meet(c)?.[0]?.any ?? []).map((way) => way[0]!), tried: this.tried };
  }

  private readonly done = new Map<Need, Need>();
  /** A need as it stands in the end. */
  private settled(n: Need): Need {
    const had = this.done.get(n) ?? { n: n.n, any: n.any };
    this.done.set(n, had);
    return had;
  }

  /** The world at each moment, if the player does nothing at all. */
  private eras(): Era[] {
    let state = startGame(this.rt);
    for (const id of state.player.knownEntities) this.start.add(id);
    const out: Era[] = [{ at: 0, before: 0, state }];
    for (;;) {
      const r = step(this.rt, state, { type: "wait", minutes: EVERY });
      if (!r.ok) throw new Error(r.errors.join("; "));
      state = r.state;
      if (state.player.ended) return out;
      out.push({ at: state.player.clock, before: out.at(-1)!.at, state });
    }
  }

  // ---------- The pool ----------

  /** What comes by itself: the briefing, and the tips so far. */
  private arrivals(): void {
    const { player, world } = this.era.state;
    const sim = new Sim(this.b, this.era.state, this.rt.resolvers);
    const gains: Gain[] = player.knownEntities.filter((id) => this.start.has(id)).map((id) => ({ atom: atom.known(id), at: 0, needs: [] }));
    for (const id of player.visited) gains.push({ atom: atom.visited(id), at: 0, needs: [] });
    for (const id of Object.keys(player.evidence) as EvId[]) {
      const { item } = player.evidence[id]!;
      const a = this.pool(sim, item, world.evidenceProvenance[id]!);
      if (a) gains.push({ atom: a, at: item.acquiredAt, needs: [] });
      for (const x of this.namedIn(item)) if (!this.start.has(x)) gains.push({ atom: atom.known(x), at: item.acquiredAt, needs: [] });
    }
    for (const id of player.knownEntities) if (!gains.some((g) => g.atom === atom.known(id))) gains.push({ atom: atom.known(id), at: this.era.at, needs: [] });
    this.add({ key: "arrives", how: { kind: "arrives" }, label: "comes by itself", obvious: true, improper: false, minutes: 0, wait: 0, gains, needs: () => [] });
  }

  /** Keeps a record if it shows something, or is unlike those there are. Gives its atom if it is kept. */
  private pool(sim: Sim, view: EvidenceView, hidden: EvidenceHidden): string | undefined {
    const a = recordAtom(view, hidden);
    if (this.records.has(a)) return a;
    const shows = (hidden.supports ?? hidden.derivedFrom.flatMap((d) => sim.eventById(d)?.facts ?? [])).filter((f) => this.b.facts.get(f)?.truth);
    const points = pointsTo(sim, view, hidden, this.withPointers);
    const spec = evidenceSpec(this.b.vocabulary, view.category, view.subtype);
    const values = (spec?.columns ?? []).flatMap((c) => listOf(view.data[c.key]).flatMap((v) => this.worth(c.format, v).map((q) => [c.format as IdentifierFormat, q, v] as const)));
    const alike = key([view.category, view.subtype, hidden.improper ? "improper" : view.legalBasis, [...new Set(this.namedIn(view))].sort(), values]);
    const n = this.alike.get(alike) ?? 0;
    if (shows.length + points.length === 0 && n >= ALIKE) return undefined;
    this.alike.set(alike, n + 1);
    const id = `${this.b.manifest.id}:ev.r${1_000_000 + this.records.size}_1` as EvId;
    const p: Pooled = { atom: a, view: { ...view, id }, hidden: { ...hidden, evidenceId: id }, shows, points };
    this.records.set(a, p);
    this.order.push(p);
    for (const [format, q, whole] of values) this.tells(format, q, whole, a);
    return a;
  }

  private tells(format: IdentifierFormat, q: string, whole: string, from: string): void {
    const m = this.values[format];
    const v = m.get(q) ?? { whole, from: new Set<string>() };
    v.from.add(from);
    m.set(q, v);
  }

  /** What to type to look a value up, if that could lead to anything somebody wrote. */
  private worth(format: string, value: string): string[] {
    const some = (kind: string, attr: string, ok: (x: string) => boolean) =>
      [...this.story].some((id) => {
        const e = this.b.entities.get(id as EntityId);
        return e?.kind === kind && typeof e.attrs[attr] === "string" && ok(e.attrs[attr]);
      });
    if (format === "plate") {
      if (value.replace(/[?* -]/g, "").length < 2) return [];
      const pattern = platePattern(value);
      return some("vehicle", "plate", (x) => plateMatches(pattern, x)) ? [value] : [];
    }
    if (format === "phone") return some("phone", "number", (x) => x === value) ? [value] : [];
    if (format === "name") return this.written.has(plain(value)) ? nameQueries(value) : [];
    return [];
  }

  private learn(id: string): void {
    if (this.known.has(id)) return;
    this.known.add(id);
    const e = knownContext(this.b, { ...this.era.state.player, knownEntities: [id as EntityId] }).entity(id);
    const names = e?.kind === "organization" ? [{ format: "name" as const, value: e.label }] : [];
    for (const { format, value } of [...(e?.identifiers ?? []), ...names]) for (const q of this.worth(format, value)) this.tells(format, q, value, atom.known(id));
  }

  /** Adds a move, if it gives anything it didn't give before. */
  private add(d: Draft): void {
    const had = this.given.get(d.key) ?? new Set<string>();
    this.given.set(d.key, had);
    const gains = d.gains.filter((g) => !had.has(g.atom));
    for (const g of gains) {
      had.add(g.atom);
      this.atoms.add(g.atom);
      if (g.atom.startsWith("known ")) this.learn(g.atom.slice(6));
    }
    if (gains.length > 0) this.drafts.push({ ...d, gains });
  }

  private namedIn(v: EvidenceView): string[] {
    const spec = evidenceSpec(this.b.vocabulary, v.category, v.subtype);
    return spec ? [...namedEntities(v, spec), ...listOf(v.data["mentions"]).filter((x) => this.b.entities.has(x as EntityId))] : [];
  }

  // ---------- Copies ----------

  private fork(give: { records?: readonly Pooled[]; consents?: readonly { from: string; source: string }[]; leaves?: readonly Authority[]; held?: readonly string[]; at?: readonly Site[] } = {}): Probe {
    const s = JSON.parse(this.lean) as GameState;
    const p = s.player;
    p.knownEntities = [...this.known].sort() as EntityId[];
    for (const r of give.records ?? []) hand(s, r);
    for (const c of give.consents ?? []) p.consents.push({ from: c.from as CharId, source: c.source as EntityId, at: p.clock });
    p.authorities.push(...(give.leaves ?? []));
    (give.held ?? []).forEach((what, i) => {
      p.held.push({ what: what as EntityId, seq: HELD_BEFORE + i });
      if (this.held.get(what)) s.world.improperRequests[String(HELD_BEFORE + i)] = "no_authority";
    });
    for (const [what, where] of give.at ?? []) p.knownLocations[what as EntityId] = where as LocId;
    return new Probe(this.open.baked, s, this.open.resolvers);
  }

  /** What a copy has that it didn't start with. `again`: the same was tried at an earlier moment. */
  private harvest(sim: Probe, before: ReadonlySet<string>, again: boolean): Gain[] {
    const { player, world } = sim.s;
    const { at, before: last, state } = this.era;
    const out = new Map<string, Gain>();
    const put = (a: string, from: number, needs: readonly string[] = []) => {
      const had = out.get(a);
      if (!had || had.needs.length > needs.length) out.set(a, { atom: a, at: from, needs });
    };
    const now = again ? at : 0;
    for (const id of sim.learned) put(atom.known(id), now);
    for (const x of player.visited) if (!state.player.visited.includes(x)) put(atom.visited(x), now);
    for (const f of player.found) put(atom.found(f.who), now);
    for (const c of player.custody) put(atom.custody(c.who), now);
    for (const [id, place] of Object.entries(player.knownLocations)) if (!before.has(atom.at(id, place))) put(atom.at(id, place), now);
    for (const h of player.held) if (h.seq < HELD_BEFORE) put(atom.held(h.what, world.improperRequests[String(h.seq)] !== undefined), now);
    for (const id of Object.keys(player.evidence) as EvId[]) {
      if (before.has(id)) continue;
      const { item } = player.evidence[id]!;
      const hidden = world.evidenceProvenance[id]!;
      const tip = sim.tips.has(id);
      if (tip && this.passing.has(recordAtom(item, hidden))) continue;
      const a = this.pool(sim, item, hidden);
      if (!a) continue;
      const named = [...new Set(this.namedIn(item))];
      if (tip) for (const x of named) put(atom.known(x), now);
      const happened = Math.max(0, ...hidden.derivedFrom.map((d) => sim.eventById(d)?.t ?? 0).filter((t) => t <= at));
      // Whom a record names without telling the player that they exist had to be known already.
      put(a, again && happened <= last ? at : happened, tip ? [] : named.filter((x) => !sim.learned.has(x) && !this.start.has(x)).map(atom.known));
    }
    for (const e of player.log) for (const a of emptyChecks(sim, e.seq)) put(a, at);
    return [...out.values()];
  }

  // ---------- Conditions ----------

  /** What it takes for a condition to hold as the world is now, with any records there are. Undefined: nothing would do. */
  private meet(c: Condition): Need[] | undefined {
    if ("all" in c) {
      const parts = c.all.map((x) => this.meet(x));
      return parts.some((p) => p === undefined) ? undefined : parts.flatMap((p) => p!);
    }
    if ("any" in c) {
      const ways = c.any.map((x) => this.meet(x)).filter((x) => x !== undefined);
      if (ways.some((w) => w.length === 0)) return [];
      return ways.length ? [open(() => ways.flatMap((w) => (w.length === 1 && w[0]!.n === 1 ? w[0]!.any : [w.flatMap((n) => n.any[0]!)])))] : undefined;
    }
    if ("hasEvidenceMatching" in c) {
      const k = key(c);
      const m = this.hits.get(k) ?? { seen: 0, atoms: [] };
      this.hits.set(k, m);
      const sim = this.fork();
      for (; m.seen < this.order.length; m.seen++) {
        const r = this.order[m.seen]!;
        sim.s.player.evidence = {};
        hand(sim.s, r);
        if (sim.holds(c)) m.atoms.push(r.atom);
      }
      return m.atoms.length ? [open(() => m.atoms.map((a) => [a]))] : undefined;
    }
    if ("knowsEntity" in c) return this.known.has(c.knowsEntity) ? [one(atom.known(c.knowsEntity))] : undefined;
    if ("visited" in c) return this.atoms.has(atom.visited(c.visited)) ? [one(atom.visited(c.visited))] : undefined;
    return this.fork().holds(c) ? [] : undefined;
  }

  /** A record for each need that takes one. */
  private pick(needs: readonly Need[]): Pooled[] {
    return [...new Set(needs.flatMap((n) => n.any[0]!))].flatMap((a) => this.records.get(a) ?? []);
  }

  // ---------- Requests and searches ----------

  private actions(): void {
    const { entityLocations } = this.era.state.world;
    // Where the player could have seen things, as far as they still are there.
    const sites = [...this.atoms].flatMap((a): Site[] => {
      const [what, id, place] = a.split(" ");
      return what === "at" && entityLocations[id as EntityId] === place ? [[id!, place!]] : [];
    });
    const offers = (held: readonly string[]) => availableActions(this.open, this.fork({ consents: this.consents, leaves: this.leaves, at: sites, records: this.order, held }).s);
    const all = offers([...this.held.keys()]);
    // What the player has taken can't be taken again, but there may be another way to it.
    const fresh = offers([]);
    for (const a of this.b.actions.values()) {
      if (a.resolve === INTERVIEW_RESOLVER) continue;
      const offer = (a.target?.held === false ? fresh : all).find((o) => o.id === a.id);
      if (offer) this.tryAll(a, offer, sites);
    }
  }

  private tryAll(a: ActionDef, offer: ActionOffer, sites: readonly Site[]): void {
    const entry = this.meet({ all: [...a.prerequisites, ...a.availability] });
    if (!entry) return;
    const queries = a.params.query === undefined ? [{}] : this.queriesFor(offer.queryFields ?? []);
    for (const t of offer.targets ?? [undefined]) {
      if (t && !this.story.has(t.id)) continue;
      if (a.authorization?.needsCharge && !this.custody.has(t!.id)) continue;
      const site = sites.find(([id]) => id === t?.id);
      for (const against of t?.against ?? [undefined]) {
        if (against && !this.story.has(against)) continue;
        for (const q of queries) {
          const base: ActMove = { action: a.id, ...(t ? { target: t.id } : {}), ...(against ? { against } : {}), ...(q.query ? { query: q.query } : {}), ...(q.whole ? { about: q.whole } : {}) };
          const needs = [...entry, ...(q.typed ? [q.typed] : [])];
          for (const basis of t?.bases ?? [undefined]) {
            if (!basis) this.tryOne(a, base, needs, site, false);
            else {
              const asks = a.onSite && basis.minutes !== undefined;
              const how: ActMove = {
                ...base,
                authorization: basis.kind,
                ...(basis.from ? { consentFrom: basis.from } : {}),
                ...(basis.minCitations ? { cite: basis.minCitations } : {}),
                ...(asks ? { asks: true } : {}),
              };
              this.tryOne(a, how, needs, site, basis.granted === true);
            }
          }
        }
      }
    }
  }

  /** What could be typed into a search. Fields nobody has to fill in are left alone. */
  private queriesFor(fields: readonly QueryField[]): { query?: QueryValues; typed?: Need; whole?: string }[] {
    let settings: QueryValues[] = [{}];
    for (const f of fields) if (f.kind === "select" && !f.optional) settings = settings.flatMap((s) => f.options!.map((o) => ({ ...s, [f.name]: o })));
    const typed = fields.filter((f) => f.kind === "text" && f.takes);
    if (typed.length === 0) return fields.some((f) => f.kind === "text" && !f.optional) ? [] : settings.map((query) => ({ query }));
    return typed.flatMap((f) =>
      [...this.values[f.takes!]].flatMap(([v, { whole, from }]) => {
        const need = open(() => [...from].map((a) => [a]));
        return settings.map((s) => ({ query: { ...s, [f.name]: v }, typed: need, whole }));
      }),
    );
  }

  private tryOne(a: ActionDef, how: ActMove, extra: readonly Need[], site: Site | undefined, granted: boolean): void {
    const { at, before } = this.era;
    const k = key([how, site?.[1], granted]);
    const last = this.triedAt.get(k);
    if (last === at) return;
    // A register answers the same at any time.
    if (last !== undefined && !a.params.window && !a.onSite && a.processingTime === undefined && !this.stirring.has(a.id)) return;
    if (how.asks && this.leaves.some((l) => l.subsystem === a.subsystem && l.target === how.target && l.basis === how.authorization && l.from === how.consentFrom)) return;
    const cited = how.cite ? this.cite(a, how) : [];
    if (!cited) return;
    this.triedAt.set(k, at);

    const again = last !== undefined;
    const isCheck = [...this.b.facts.values()].some((f) => f.absences.some((x) => x.action === a.id && x.target === how.target));
    const windows: (TimeWindow | undefined)[] = [a.params.window ? { from: again && !isCheck ? before : this.since(a, how.target), to: at } : undefined];
    for (let i = 0; i < windows.length; i++) {
      const window = windows[i];
      const cmd: ActCommand = {
        type: "act",
        action: how.action,
        ...(how.target ? { target: how.target } : {}),
        ...(how.against ? { against: how.against } : {}),
        ...(window ? { window } : {}),
        ...(how.query ? { query: how.query } : {}),
        ...(how.authorization ? { authorization: how.authorization } : {}),
        ...(how.consentFrom ? { consentFrom: how.consentFrom } : {}),
        citations: cited.map((r) => r.view.id),
      };
      const sim = this.fork({
        records: [...cited, ...this.pick(extra)],
        consents: this.consents,
        leaves: how.asks ? [] : this.leaves,
        held: a.target?.held === false ? [] : [...this.held.keys()],
        at: site ? [site] : [],
      });
      const had = new Set<string>([...Object.keys(sim.s.player.evidence), ...(site ? [atom.at(...site)] : [])]);
      const leaves = sim.s.player.authorities.length;
      this.tried++;
      if (sim.check(cmd).length > 0) continue;
      sim.perform(cmd);
      const done = sim.now;
      while (!sim.ended && sim.s.player.pendingRequests.length > 0) sim.advance(Math.min(...sim.s.player.pendingRequests.map((r) => r.readyAt)));
      if (appealsIn(sim.s.world.appendedEvents).length > appealsIn(this.era.state.world.appendedEvents).length) {
        this.stirring.add(a.id);
        sim.advance(sim.now + TIPS_WAIT);
      }
      if (i === 0 && window && wasTooBroad(sim)) windows.push(...this.narrow(a, how.target, window));

      const gains = this.harvest(sim, had, again);
      for (const l of sim.s.player.authorities.slice(leaves)) {
        if (!this.leaves.some((x) => atom.leave(x) === atom.leave(l))) this.leaves.push(l);
        gains.push({ atom: atom.leave(l), at: again ? at : 0, needs: [] });
      }
      const improper = Object.keys(sim.s.world.improperRequests).some((x) => Number(x) < HELD_BEFORE);
      for (const h of sim.s.player.held) if (h.seq < HELD_BEFORE) this.held.set(h.what, (this.held.get(h.what) ?? true) && improper);
      const move: ActMove = { ...how, ...(window ? { window } : {}) };
      const lead = leadOf(this.b, move);
      this.add({
        key: key([k, i > 0 ? window : null]),
        how: { kind: "act", ...move },
        lead: lead.key,
        label: lead.label,
        obvious: isVisit(a) && this.start.has(how.target ?? ""),
        improper,
        gains,
        minutes: done - at,
        wait: sim.now - done,
        needs: () => [...extra, ...this.needsOf(a, how, site, granted)],
      });
    }
  }

  /** How far back to ask. Only where something in the story is older is it worth going further. */
  private since(a: ActionDef, target: string | undefined): number {
    const own = SUBSYSTEMS[a.subsystem]?.vocabulary.eventTypes ?? {};
    const isSource = target !== undefined && this.b.entities.get(target as EntityId)!.kind === "source";
    const old = this.b.events.some((e) => e.t < -RECENT && e.facts.length > 0 && (target === undefined ? own[e.type] !== undefined : isSource || e.actors.includes(target as EntityId)));
    return old ? this.earliest : Math.max(this.earliest, -RECENT);
  }

  /** Short stretches around what happened, for a request that can't be answered for the whole time. */
  private narrow(a: ActionDef, target: string | undefined, w: TimeWindow): TimeWindow[] {
    const matters = new Set<string>([...this.b.facts.values()].filter((f) => f.importance === "critical" || f.importance === "supporting").map((f) => f.id));
    const own = SUBSYSTEMS[a.subsystem]?.vocabulary.eventTypes ?? {};
    // What happened has to have been in the reach of what is asked: at a place it looks after.
    const reached = (place: string | undefined, depth = 0): boolean =>
      place === target || (place !== undefined && depth < 4 && (this.b.entities.get(place as EntityId)?.links ?? []).some((l) => reached(l.to, depth + 1)));
    const out: TimeWindow[] = [];
    for (const { t, facts, type, location } of this.b.events) {
      if (target !== undefined && own[type] === undefined && !reached(location)) continue;
      if (t < w.from || t > w.to || !facts.some((f) => matters.has(f)) || t <= (out.at(-1)?.to ?? -Infinity)) continue;
      out.push({ from: t - NARROW, to: Math.min(w.to, t + NARROW) });
    }
    return out;
  }

  private needsOf(a: ActionDef, how: ActMove, site: Site | undefined, granted: boolean): Need[] {
    const { target, against, consentFrom: from } = how;
    const out: Need[] = [];
    if (target) out.push(one(atom.known(target)));
    if (against) out.push(one(atom.known(against)));
    if (a.onSite && site) out.push(one(atom.at(...site)));
    if (a.target?.held) out.push(one(atom.held(target!, this.held.get(target!) === true)));
    if (a.params.against?.held) out.push(one(atom.held(against!, this.held.get(against!) === true)));
    // Leave or consent for the place covers what lies there.
    const covering = [target, site?.[1]].filter((x): x is string => x !== undefined);
    if (granted) {
      out.push({ n: 1, any: this.leaves.filter((l) => l.subsystem === a.subsystem && covering.includes(l.target) && l.basis === how.authorization && l.from === from).map((l) => [atom.leave(l)]) });
    } else if (how.authorization === "consent") {
      if (this.b.entities.get(from!)?.kind === "character") out.push({ n: 1, any: covering.filter((x) => this.consents.some((c) => c.from === from && c.source === x)).map((x) => [atom.consent(from!, x)]) });
      else out.push(one(atom.known(from!)));
    } else if (how.cite) out.push(...this.grounds(a, how));
    else if (how.authorization === "exigent") {
      const inDanger = (this.b.manifest.exigency ?? []).filter((x) => this.known.has(x.subject));
      if (inDanger.length > 0) out.push({ n: 1, any: inDanger.map((x) => [atom.known(x.subject)]) });
    }
    return out;
  }

  // ---------- Grounds ----------

  /** The records there are that count as grounds here. */
  private counting(a: ActionDef, target: string): string[] {
    const k = key([a.authorization?.needsCharge, target]);
    const had = this.groundsAt.get(k);
    if (had && had.records === this.order.length && had.known === this.known.size) return had.atoms;
    const sim = this.fork({ records: this.order });
    const ids = new Set<string>(groundsAmong(sim, a, this.b.entities.get(target)!, this.order.map((r) => r.view.id)));
    const atoms = this.order.filter((r) => ids.has(r.view.id)).map((r) => r.atom);
    this.groundsAt.set(k, { records: this.order.length, known: this.known.size, atoms });
    return atoms;
  }

  /** Of these, the ones an arrest can rest on: they show something the person did. */
  private chargeable(target: string, atoms: readonly string[]): string[] {
    const did = new Set<string>(this.b.characters.get(target as CharId)?.charges?.flatMap((c) => c.facts));
    return atoms.filter((x) => !this.records.get(x)!.hidden.improper && this.records.get(x)!.shows.some((f) => did.has(f)));
  }

  /** Records to cite now, or undefined if there aren't enough. */
  private cite(a: ActionDef, how: ActMove): Pooled[] | undefined {
    const all = this.counting(a, how.target!);
    const first = a.authorization!.needsCharge ? this.chargeable(how.target!, all).slice(0, 1) : [];
    if (a.authorization!.needsCharge && first.length === 0) return undefined;
    const picked = [...new Set([...first, ...all])].slice(0, how.cite);
    return picked.length < how.cite! ? undefined : picked.map((x) => this.records.get(x)!);
  }

  /**
   * Enough records that count, each with what the player has to know for it to count: that the truck
   * on it belongs to the company whose books they want.
   */
  private grounds(a: ActionDef, how: ActMove): Need[] {
    const k = key([a.authorization?.needsCharge, how.target, how.cite]);
    const had = this.needed.get(k) ?? this.groundsFor(a, how);
    this.needed.set(k, had);
    return had;
  }

  private groundsFor(a: ActionDef, how: ActMove): Need[] {
    const target = this.b.entities.get(how.target!)!;
    const all = this.counting(a, target.id);
    const sim = this.fork({ records: all.map((x) => this.records.get(x)!) });
    const ids = all.map((x) => this.records.get(x)!.view.id);
    const passing = (known: Iterable<string>) => {
      sim.s.player.knownEntities = [...new Set([...this.start, target.id, ...known])].sort() as EntityId[];
      const found = new Set<string>(groundsAmong(sim, a, target, ids));
      return new Set(all.filter((x) => found.has(this.records.get(x)!.view.id)));
    };
    const ways = new Map<string, readonly string[]>();
    const note = (found: Iterable<string>, links: readonly string[]) => {
      for (const x of found) if (!ways.has(x)) ways.set(x, [x, ...links]);
    };
    note(passing([]), []);
    const near = this.around(tiedTo(this.fork(), target, this.known));
    for (const c of near) if (ways.size < all.length) note(passing([c]), [atom.known(c)]);
    // The rest hang on more than one link.
    const rest = all.filter((x) => !ways.has(x));
    if (rest.length > 0) {
      let needed = [...this.known];
      for (const c of near) {
        const without = needed.filter((x) => x !== c);
        const found = passing(without);
        if (rest.every((x) => found.has(x))) needed = without;
      }
      note(rest, needed.filter((x) => near.includes(x)).map(atom.known));
    }
    const need = (n: number, atoms: readonly string[]): Need => ({ n, any: atoms.map((x) => ways.get(x)!) });
    return [need(how.cite!, all), ...(a.authorization!.needsCharge ? [need(1, this.chargeable(target.id, all))] : [])];
  }

  /** What the player could know that is linked to any of these, near enough to matter. */
  private around(ids: Iterable<string>): string[] {
    const near = new Set<string>(ids);
    for (let i = 0; i < 2; i++) {
      for (const id of this.known) {
        const links = this.b.entities.get(id)?.links ?? [];
        if (links.some((l) => near.has(l.to))) near.add(id);
        if (near.has(id)) for (const l of links) if (this.known.has(l.to)) near.add(l.to);
      }
    }
    return [...near].filter((x) => this.known.has(x) && !this.start.has(x) && !isGeneratedId(x)).sort();
  }

  // ---------- Interviews ----------

  private talks(): void {
    const action = [...this.b.actions.values()].find((a) => a.resolve === INTERVIEW_RESOLVER);
    if (!action) return;
    for (const who of [...this.known].sort()) {
      const ch = this.b.characters.get(who as CharId);
      if (ch && !isGeneratedId(who)) this.talk(action, ch);
    }
  }

  private talk(action: ActionDef, ch: Character): void {
    const told = this.told.get(ch.id) ?? new Set<string>();
    this.told.set(ch.id, told);
    const text = this.b.interviewText.get(ch.id)?.statements ?? [];
    const tellable = ch.knowledge.filter((k) => text.some((s) => s.factId === k.factId || s.factId === k.disclosure.lieWith));
    const left = tellable.filter((k) => !told.has(k.factId));
    const sources = [...ch.consentAuthority, ...(ch.offers ?? [])].flatMap((x) => (x.sourceIds as readonly string[]).map((source) => ({ source, when: x.when ?? [] })));
    const askable = sources.filter((s) => (s.source === ch.id || this.known.has(s.source)) && !this.atoms.has(atom.consent(ch.id, s.source)));
    if (left.length === 0 && askable.length === 0) return;
    // Worth another call once there is more to ask about or to show.
    const shows = left.some((k) => k.disclosure.unlockedBy) || askable.some((s) => s.when.length > 0) ? this.order.length : 0;
    const k = key(["talk", ch.id, this.era.at, left.map((x) => x.factId), askable.map((s) => s.source), this.known.size, shows]);
    if (this.triedAt.has(k)) return;
    this.triedAt.set(k, this.era.at);
    const first = this.triedAt.get(`talk ${ch.id}`) ?? this.era.at;
    this.triedAt.set(`talk ${ch.id}`, first);
    const again = first < this.era.at;

    const cmd: ActCommand = { type: "act", action: action.id, target: ch.id, citations: [] };
    const begun = this.fork();
    this.tried++;
    if (begun.check(cmd).length > 0 || !isInterview(begun, cmd)) return;
    const had = Object.keys(begun.s.player.evidence);
    begun.perform(cmd);
    if (begun.lastResult?.code !== "ok") return;
    const opening = JSON.stringify(begun.s);

    /** One thing asked, after showing what there is to show. `only`: the facts that opens. */
    const says = (show: readonly Need[], ask: TalkMove["ask"], only?: ReadonlySet<string>): { told: string[]; consents: string[] } => {
      const sim = new Probe(this.open.baked, JSON.parse(opening) as GameState, this.open.resolvers);
      for (const x of begun.learned) sim.learned.add(x);
      const shown = this.pick(show);
      this.tried++;
      for (const r of shown) hand(sim.s, r);
      for (const r of shown) if (checkInterview(sim, { type: "interview_present", evidence: r.view.id }).length === 0) converse(sim, { type: "interview_present", evidence: r.view.id });
      if (ask) {
        const asked = { type: "interview_ask" as const, ...ask };
        if (checkInterview(sim, asked).length > 0) return { told: [], consents: [] };
        converse(sim, asked);
      }
      // What opened only by chance, with the very record picked here, is a move of its own.
      const telling = Object.entries(sim.s.world.interviews[ch.id]!.told);
      const byChance = telling.filter(([f]) => only && !only.has(f) && !told.has(f)).map(([, id]) => id as string);
      const gains = this.harvest(sim, new Set([...had, ...shown.map((r) => r.view.id), ...byChance]), again);
      const { consents } = sim.s.player;
      for (const c of consents) {
        gains.push({ atom: atom.consent(c.from, c.source), at: again ? this.era.at : 0, needs: [] });
        if (!this.consents.some((x) => x.from === c.from && x.source === c.source)) this.consents.push({ from: c.from, source: c.source });
      }
      const how: TalkMove = { action: action.id, who: ch.id, show, ...(ask ? { ask } : {}) };
      const lead = leadOf(this.b, how);
      this.add({
        key: key(["talk", ch.id, show.map((n) => n.any.slice(0, 1)), ask ?? null]),
        how: { kind: "talk", ...how },
        lead: lead.key,
        label: lead.label,
        obvious: false,
        improper: false,
        gains,
        minutes: sim.now - this.era.at,
        wait: 0,
        needs: () => [one(atom.known(ch.id)), ...show, ...(ask?.subject ? [one(atom.known(ask.subject))] : [])],
      });
      return { told: telling.map(([f]) => f).filter((f) => !only || only.has(f)), consents: consents.map((c) => c.source) };
    };
    const note = (facts: readonly string[]) => {
      for (const f of facts) told.add(f);
    };
    /** Asks, and asks harder if that brings less than the question could. */
    const ask = (q: Asking, show: readonly Need[], only?: ReadonlySet<string>) => {
      const r = says(show, { ...q.ask, press: false }, only).told;
      if (q.reaches.some((f) => (!only || only.has(f)) && !r.includes(f))) note(says(show, { ...q.ask, press: true }, only).told);
      note(r);
    };

    note(says([], undefined).told);
    const questions = this.questions(tellable);
    for (const q of questions) if (q.reaches.some((f) => !told.has(f))) ask(q, []);

    // What only opens up once something is shown. Facts with the same key to them go together.
    const groups = new Map<string, { needs: Need[]; facts: Set<string> }>();
    for (const x of tellable) {
      if (told.has(x.factId) || !x.disclosure.unlockedBy) continue;
      const k = key(x.disclosure.unlockedBy);
      const needs = groups.get(k)?.needs ?? this.meet({ any: x.disclosure.unlockedBy });
      if (!needs || needs.length === 0) continue;
      groups.set(k, { needs, facts: (groups.get(k)?.facts ?? new Set()).add(x.factId) });
    }
    for (const g of groups.values()) {
      note(says(g.needs, undefined, g.facts).told);
      for (const q of questions) if (q.reaches.some((f) => g.facts.has(f) && !told.has(f))) ask(q, g.needs, g.facts);
    }

    for (const s of askable) {
      const { kind } = this.b.entities.get(s.source as EntityId)!;
      const needs = this.meet({ all: s.when });
      const topic = this.b.topics.find((t) => t.consent && (t.subject ? t.subject.includes(kind) && s.source !== ch.id : s.source === ch.id));
      if (!needs || !topic) continue;
      for (const press of [false, true]) {
        if (says(needs, { topic: topic.id as TopicId, ...(topic.subject ? { subject: s.source as EntityId } : {}), press }, new Set()).consents.includes(s.source)) break;
      }
    }
  }

  /** The questions that reach any of this, about something the player knows. */
  private questions(knowledge: Character["knowledge"]): Asking[] {
    const out = new Map<string, Asking>();
    const put = (ask: Asking["ask"]) => out.set(key(ask), { ask, reaches: [] });
    const kindOf = (id: string) => this.b.entities.get(id as EntityId)!.kind;
    for (const k of knowledge) {
      for (const m of k.disclosure.topics ?? []) {
        const t = this.b.topics.find((x) => x.id === (typeof m === "string" ? m : m.topic));
        if (!t || t.consent) continue;
        const asked = typeof m === "string" ? { topic: m } : m;
        const window = t.window ? { from: asked.window?.from ?? -1440, to: Math.min(this.era.at, asked.window?.to ?? 0) } : undefined;
        if (window && window.from > window.to) continue;
        const subject = !t.subject ? undefined : (asked.subject ?? [...this.known].find((x) => !isGeneratedId(x) && t.subject!.includes(kindOf(x))));
        if (t.subject && (subject === undefined || !this.known.has(subject))) continue;
        put({ topic: t.id as TopicId, ...(subject ? { subject: subject as EntityId } : {}), ...(window ? { window } : {}) });
      }
      if (k.disclosure.topics) continue;
      const about = new Set([k.factId, k.disclosure.lieWith].flatMap((f) => (f ? (this.b.facts.get(f)?.about ?? []) : [])));
      for (const t of this.b.topics) if (t.open) for (const s of about) if (this.known.has(s) && t.subject!.includes(kindOf(s))) put({ topic: t.id as TopicId, subject: s });
    }
    for (const q of out.values()) {
      const topic = this.b.topics.find((t) => t.id === q.ask.topic)!;
      q.reaches = knowledge.filter((k) => reaches({ facts: this.b.facts }, k, { ...q.ask, topic, press: false })).map((k) => k.factId);
    }
    return [...out.values()];
  }
}

// ---------- Helpers ----------

function hand(s: GameState, r: Pooled): void {
  s.player.evidence[r.view.id] = { item: r.view, flagged: false, notes: "", tags: [] };
  s.world.evidenceProvenance[r.view.id] = r.hidden;
}

const listOf = (v: unknown): string[] => (Array.isArray(v) ? v : [v]).filter((x): x is string => typeof x === "string" && x !== "");
const plain = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

const wasTooBroad = (sim: Sim) =>
  sim.s.player.log.some((l) => l.tooBroad) || sim.s.player.inbox.some((i) => i.kind === "request" && i.notes.some((n) => n.code === "too_many_matches"));

/** A name as it stands, and the last word of it: the family's, if it is a person's. */
function nameQueries(name: string): string[] {
  const last = name.split(/\s+/).at(-1)!;
  return last.replace(/[^\p{L}]/gu, "").length >= 3 ? [...new Set([last, name])] : [name];
}

/**
 * What somebody wrote for this case, and what of its setting it has to do with: everything its own
 * things are linked to, that its facts are about or that took part in what shows them. Sources are
 * always in: there is no telling which camera saw something.
 */
function storyOf(b: Runtime["baked"]): Set<string> {
  const out = new Set<string>();
  const add = (id: string) => {
    if (!isGeneratedId(id) && b.entities.has(id as EntityId)) out.add(id);
  };
  for (const e of b.entities.values()) {
    if (isGeneratedId(e.id)) continue;
    if (parseId(e.id)!.namespace === b.manifest.id) for (const id of [e.id, ...e.links.map((l) => l.to)]) add(id);
    if (e.kind === "source") add(e.id);
  }
  for (const id of b.manifest.knownAtStart) add(id);
  for (const f of b.facts.values()) f.about.forEach(add);
  const sent = [...b.behaviorRules, ...b.schedule].flatMap((r) => r.effects.flatMap((x) => (x.type === "appendEvents" ? x.events : [])));
  for (const e of [...b.events, ...sent]) if (e.facts.length > 0) for (const id of [...e.actors, ...(e.location ? [e.location] : [])]) add(id);
  // Where to find them: a business at its address.
  for (const id of [...out]) {
    const e = b.entities.get(id as EntityId)!;
    if (e.kind !== "source") for (const l of e.links) add(l.to);
  }
  return out;
}

/** Every name in the story: of its people and things, and in what happened. */
function writtenNames(b: Runtime["baked"], story: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  const walk = (v: unknown): void => {
    if (typeof v === "string") out.add(plain(v));
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v !== null && typeof v === "object") Object.values(v).forEach(walk);
  };
  for (const id of story) {
    const e = b.entities.get(id as EntityId)!;
    if (e.kind === "character") out.add(plain((e as Character).name));
    walk(e.attrs);
  }
  for (const e of b.events) if (parseId(e.id)!.namespace === b.manifest.id && !b.generatedBy.has(e.id) && !b.derivedBy.has(e.id)) walk(e.payload);
  return out;
}
